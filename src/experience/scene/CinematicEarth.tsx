import { stratosphere } from "./stratosphere";
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { ClampToEdgeWrapping, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Matrix3, Matrix4, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace, TextureLoader, Vector3, Vector4, WebGLRenderTarget } from "three";
import type { CinematicFrame } from "./cinematicTypes";
import { EARTH_RADIUS_KM, earthBackdropSize, sampleGeographicObserver } from "./spatialEnvironment";

/** Fixed east/up/north frame over Massachusetts, not an animated texture basis. */
function setLocalEarthBasis(matrix: Matrix3) {
  const latitude = 42 * Math.PI / 180;
  const longitude = -71 * Math.PI / 180;
  const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
  const sinLon = Math.sin(longitude), cosLon = Math.cos(longitude);
  matrix.set(
    -sinLon, cosLat * cosLon, -sinLat * cosLon,
    0, sinLat, cosLat,
    cosLon, cosLat * sinLon, -sinLat * sinLon,
  );
}

function closeProjection(a: Matrix4, b: Matrix4, tolerance: number) {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > tolerance) return false;
  return true;
}

const ROTATION_ELEMENTS = [0, 1, 2, 4, 5, 6, 8, 9, 10] as const;
function closeRotation(a: Matrix4, b: Matrix4, tolerance: number) {
  for (const i of ROTATION_ELEMENTS) if (Math.abs(a.elements[i] - b.elements[i]) > tolerance) return false;
  return true;
}

const vertexShader = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  // Independent of the metre-scale scene and its near/far clipping planes.
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const fragmentShader = /* glsl */ `
precision highp float;
varying vec2 vNdc;
uniform mat4 uProjectionInverse;
uniform mat3 uCameraRotation;
uniform mat3 uLocalToEarth;
uniform vec3 uEyeKm;
uniform vec3 uSunDirection;
uniform sampler2D uSurface;
uniform sampler2D uClouds;
uniform sampler2D uRegional;
uniform sampler2D uDetail;
uniform float uDetailMix;

const float PI = 3.141592653589793;
const float R = 6371.0;
const float CLOUD_HEIGHT = 6.0;
const vec3 BETA_R = vec3(0.0058, 0.0135, 0.0331);
const vec3 BETA_M = vec3(0.0020);

// Camera, ray, sun and spherical normals all use the local east/up/north basis.
// Distances in this shader are kilometres. Only the texture lookup uses ECEF.
vec2 earthUv(vec3 localNormal) {
  vec3 earth = uLocalToEarth * localNormal;
  return vec2(atan(earth.z, earth.x) / (2.0 * PI) + 0.5,
              asin(clamp(earth.y, -1.0, 1.0)) / PI + 0.5);
}

float regionalWeight(vec2 lonLat) {
  vec2 edge = min(lonLat - vec2(-78.0, 34.0), vec2(-64.0, 48.0) - lonLat);
  return smoothstep(0.0, 0.5, min(edge.x, edge.y));
}

// Returns the near shell intersection. Camera is above both shells.
float shellDistance(vec3 eye, vec3 ray, float radius) {
  float b = dot(eye, ray);
  // Factored c preserves precision at only 8--30 km above a 6371 km sphere.
  float eyeRadius = length(eye);
  float c = (eyeRadius - radius) * (eyeRadius + radius);
  float discriminant = b * b - c;
  if (discriminant < 0.0 || b >= 0.0) return -1.0;
  return c / max(-b + sqrt(max(discriminant, 0.0)), 0.0001);
}

float scaledErfc(float z) {
  float t = 1.0 / (1.0 + 0.3275911 * z);
  return (((((1.061405429 * t - 1.453152027) * t)
             + 1.421413741) * t - 0.284496736) * t
             + 0.254829592) * t;
}

// Analytic Chapman-style air column for an exponential spherical atmosphere.
// A parabolic tangent path gives a Gaussian density integral. The erfcx
// approximation avoids cancellation/overflow for upward-facing rays. Blend
// to the plane-parallel column above 7 degrees, where it is already accurate.
// No ray-march loop or atmosphere textures are needed.
float skyColumn(float eyeRadius, float mu, float scaleHeight) {
  float height = max(eyeRadius - R, 0.0);
  float density = exp(-height / scaleHeight);
  float a = max((1.0 - mu * mu) / (2.0 * eyeRadius * scaleHeight), 0.00000001);
  float rootA = sqrt(a);
  float z = clamp(mu / (2.0 * scaleHeight * rootA), -7.5, 7.5);
  float erfcx = scaledErfc(abs(z));
  if (z < 0.0) erfcx = 2.0 * exp(z * z) - erfcx;
  float tangent = density * 0.886226925 * erfcx / rootA;
  float vertical = density * scaleHeight / max(mu, 0.02);
  return min(mix(tangent, vertical, smoothstep(0.08, 0.16, mu)), 2000.0);
}

float surfaceColumn(float eyeRadius, float surfaceHeight, float mu, float distance, float scaleHeight) {
  float eyeHeight = max(eyeRadius - R, 0.05);
  float density = exp(-eyeHeight / scaleHeight);
  float vertical = scaleHeight * max(exp(-surfaceHeight / scaleHeight) - density, 0.0)
                   / max(-mu, 0.045);
  if (mu < -0.28) return vertical;
  float a = max((1.0 - mu * mu) / (2.0 * eyeRadius * scaleHeight), 0.00000001);
  float rootA = sqrt(a);
  float z0 = mu / (2.0 * scaleHeight * rootA);
  float z1 = min(z0 + rootA * distance, 0.0);
  // Both integration limits are on the approaching side of the tangent.
  // Factoring erfcx avoids subtracting two nearly equal erf(-large) values.
  float endDensity = exp(min(-eyeHeight / scaleHeight + z0 * z0 - z1 * z1, 0.0));
  float tangent = 0.886226925 / rootA
                  * (endDensity * scaledErfc(-z1) - density * scaledErfc(-z0));
  return max(mix(tangent, vertical, smoothstep(0.16, 0.28, -mu)), 0.0);
}

${stratosphere}
void main() {
  // Inverting the actual projection retains asymmetric/off-axis view offsets.
  vec4 view = uProjectionInverse * vec4(vNdc, 1.0, 1.0);
  vec3 ray = normalize(uCameraRotation * (view.xyz / view.w));
  vec3 sun = normalize(uSunDirection);
  float eyeRadius = length(uEyeKm);
  float eyeHeight = max(eyeRadius - R, 0.05);
  float mu = dot(uEyeKm / eyeRadius, ray);
  float groundDistance = shellDistance(uEyeKm, ray, R);
  float cloudDistance = shellDistance(uEyeKm, ray, R + CLOUD_HEIGHT);
  bool groundHit = groundDistance > 0.0;
  bool cloudHit = cloudDistance > 0.0;

  float airR;
  float airM;
  float regionalComposite = 0.0;
  vec3 radiance = vec3(0.0);
  if (groundHit) {
    vec3 normal = normalize(uEyeKm + ray * groundDistance);
    vec2 globalUv = earthUv(normal);
    vec2 lonLat = (globalUv - 0.5) * vec2(360.0, 180.0);
    // NASA GIBS MODIS Terra true colour, 2024-06-21. This is geographic
    // context, not imagery from the 2025 flight. The source's top is north;
    // TextureLoader's flipY gives the usual south=0 / north=1 sampler V.
    vec2 regionalUv = (lonLat - vec2(-78.0, 34.0)) / vec2(14.0);
    regionalComposite = regionalWeight(lonLat);
    vec3 albedo = vec3(0.0);
    if (regionalComposite < 1.0) {
      albedo = min(texture2D(uSurface, globalUv).rgb * 1.8, vec3(0.85));
    }
    if (regionalComposite > 0.0) {
      // Regional true colour already contains clouds and historical lighting.
      // Preserve its contrast rather than boosting/clipping the cloud whites.
      albedo = mix(albedo, texture2D(uRegional, regionalUv).rgb, regionalComposite);
    }
    if (uDetailMix > 0.0) {
      // Native 30 m Landsat/WELD annual imagery supplies local terrain detail.
      // This bounded historical patch is not an upscaled MODIS photograph.
      vec2 detailUv = (lonLat - vec2(-71.6, 41.3)) / vec2(1.8);
      vec2 edge = min(lonLat - vec2(-71.6, 41.3), vec2(-69.8, 43.1) - lonLat);
      float weight = smoothstep(0.0, 0.10, min(edge.x, edge.y));
      if (weight > 0.0) {
        vec4 detail = texture2D(uDetail, detailUv);
        // Nodata retains the broad regional map, including the ocean.
        albedo = mix(albedo, detail.rgb, weight * detail.a * uDetailMix);
      }
    }
    // Dark New England forest is not ocean. Preserve the actual atlas colour;
    // a luminance-based water replacement erases this whole regional texture.
    // The water heuristic gates only the global atlas glint, never its colour.
    float water = 1.0 - smoothstep(0.0015, 0.008, albedo.r + albedo.g * 0.35);
    float daylight = max(dot(normal, sun), 0.0);
    radiance = albedo * (0.035 + daylight * 1.18);
    vec3 halfway = (sun - ray) / max(length(sun - ray), 0.0001);
    float glint = pow(max(dot(normal, halfway), 0.0), 240.0);
    radiance += vec3(0.17, 0.18, 0.17) * glint * water * daylight * (1.0 - regionalComposite);
    airR = surfaceColumn(eyeRadius, 0.0, mu, groundDistance, 8.0);
    airM = surfaceColumn(eyeRadius, 0.0, mu, groundDistance, 1.2);
  } else {
    airR = skyColumn(eyeRadius, mu, 8.0);
    airM = skyColumn(eyeRadius, mu, 1.2);
  }

  if (cloudHit && regionalComposite < 1.0) {
    vec3 normal = normalize(uEyeKm + ray * cloudDistance);
    vec2 cloudUv = earthUv(normal);
    // Rays can hit the higher cloud shell while missing the ground. Suppress
    // the global layer geographically here too, avoiding an unmatched ring
    // between the cloud-shell and ground horizons around the regional patch.
    float cloudRegional = regionalWeight((cloudUv - 0.5) * vec2(360.0, 180.0));
    float globalWeight = 1.0 - max(regionalComposite, cloudRegional);
    if (globalWeight > 0.0) {
      float mask = texture2D(uClouds, cloudUv).r;
      // The regional mask contains real thin-cloud values around 1--41/255.
      // Convert optical density to coverage instead of thresholding them away.
      // Feather out the independent cloud shell with the geographic composite;
      // overlaying it inside the patch would duplicate a different day's clouds.
      float coverage = min(1.0 - exp(-mask * 3.2), 0.96) * globalWeight;
      float daylight = max(dot(normal, sun), 0.0);
      // A real 6 km shell gives cloud/ground parallax and a higher cloud horizon.
      // Image opacity carries the cloud structure: no procedural noise overlay.
      vec3 cloud = vec3(0.94, 0.965, 0.99) * (0.045 + daylight * 1.10);
      radiance = mix(radiance, cloud, coverage);
      airR = mix(airR, surfaceColumn(eyeRadius, CLOUD_HEIGHT, mu, cloudDistance, 8.0), coverage);
      airM = mix(airM, surfaceColumn(eyeRadius, CLOUD_HEIGHT, mu, cloudDistance, 1.2), coverage);
    }
  }

  vec3 tauR = BETA_R * airR;
  vec3 tauM = BETA_M * airM;
  vec3 tau = tauR + tauM;
  vec3 transmittance = exp(-tau);
  // Representative sunlight attenuation at the densest visible section.
  float closest = max(-dot(uEyeKm, ray), 0.0);
  vec3 closestPosition = uEyeKm + ray * (groundHit ? groundDistance * 0.75 : closest);
  float minimumHeight = max(length(closestPosition) - R, 0.0);
  if (groundHit) minimumHeight = min(eyeHeight, 7.0);
  vec3 scatterNormal = normalize(closestPosition);
  float solarMu = dot(scatterNormal, sun);
  float sunColumnR = 8.0 * exp(-minimumHeight / 8.0) / max(solarMu, 0.08);
  float sunColumnM = 1.2 * exp(-minimumHeight / 1.2) / max(solarMu, 0.08);
  vec3 solarTransmission = exp(-(BETA_R * sunColumnR + BETA_M * sunColumnM));
  float sunVisibility = smoothstep(-0.10, 0.04, solarMu);
  float cosine = clamp(dot(ray, sun), -1.0, 1.0);
  // Surface illumination above is expressed as irradiance / PI. Therefore
  // normalized single-scatter phase functions carry a PI factor, giving
  // 3/16 (Rayleigh) and (1-g*g)/4 (HG), rather than a 4x-brighter sky wash.
  float rayleighPhase = 0.1875 * (1.0 + cosine * cosine);
  // Restrained physical forward scattering, without a sun sprite or bloom.
  float miePhase = 0.144375 / pow(max(1.4225 - 1.30 * cosine, 0.12), 1.5);
  vec3 phase = (tauR * rayleighPhase + tauM * miePhase) / max(tau, vec3(0.00001));
  vec3 scatter = vec3(1.12, 1.16, 1.22) * phase * solarTransmission
               * sunVisibility * (1.0 - transmittance);
  radiance = radiance * transmittance + scatter;

  // Fine cirrus above the regional photograph. A stable Earth-space
  // projection lets the wisps shear as the camera rises.
  if (cloudHit) {
    vec2 point = (uEyeKm + ray * cloudDistance).xz;
    vec2 tile = mat2(.92,.39,-.39,.92) * point;
    vec2 coord = vec2(.271,.435) + tile * vec2(.005,.012);
    float large = texture2D(uClouds,coord).r;
    float small = texture2D(uClouds,coord*2.82+.057).r;
    float cloud = smoothstep(.015,.32,.61*large+.39*small);
    float nearFade = exp(-cloudDistance*.029);
    float rim = texture2D(uClouds,coord+vec2(.002,.003)).r;
    float sheen = clamp(.64+1.9*(large-rim),.1,1.);
    radiance += cloud * nearFade * sheen * vec3(.45,.55,.74);
  }
  gl_FragColor = vec4(stratosphere(max(radiance, vec3(0.0)), ray, eyeHeight, mu),1.);
  // Linear HDR radiance only. The main-scene display quad applies tone mapping
  // and output conversion once, after sampling the half-float render target.
}`;

const displayFragmentShader = /* glsl */ `
varying vec2 vNdc;
uniform sampler2D uBackdrop;
uniform float uOpacity;
void main() {
  gl_FragColor = vec4(texture2D(uBackdrop, vNdc * 0.5 + 0.5).rgb, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Props {
  frame: MutableRefObject<CinematicFrame>;
  /** Poster fixtures opt out; live maps blend over the immediate physical sky. */
  fadeIn?: boolean;
}

class EarthMapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.warn("SkyCell Earth imagery unavailable; retaining the physical sky.", error.message); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** Imagery can fail independently of the live vehicle and physical sky. */
export default function CinematicEarth(props: Props) {
  return <EarthMapBoundary><Suspense fallback={null}><EarthWithMaps {...props} /></Suspense></EarthMapBoundary>;
}

/** Depthless kilometre environment behind the metre-scale floating-origin rig. */
function EarthWithMaps({ frame, fadeIn = true }: Props) {
  const gl = useThree((state) => state.gl);
  const width = useThree((state) => state.size.width);
  const height = useThree((state) => state.size.height);
  const pixelRatio = useThree((state) => state.viewport.dpr);
  const invalidate = useThree((state) => state.invalidate);
  // Select once per Canvas mount. A resize must not download/cache both the
  // 2k and 4k regional variants on memory-constrained devices.
  const [regionalFile] = useState(() => width < 1550 || gl.capabilities.maxTextureSize <= 4096
    ? "regional-earth-2048.webp" : "regional-earth.webp");
  const [surface, clouds, regional] = useLoader(TextureLoader, [
    `${import.meta.env.BASE_URL}textures/cinematic/nasa-bmng-june-4096.webp`,
    `${import.meta.env.BASE_URL}textures/cinematic/nasa-clouds-2048.webp`,
    `${import.meta.env.BASE_URL}textures/cinematic/${regionalFile}`,
  ]);
  const resources = useMemo(() => {
    const localToEarth = new Matrix3();
    setLocalEarthBasis(localToEarth);
    const earthMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uProjectionInverse: { value: new Matrix4() },
        uCameraRotation: { value: new Matrix3() },
        uLocalToEarth: { value: localToEarth },
        uEyeKm: { value: new Vector3(0, EARTH_RADIUS_KM + 30, 0) },
        uSunDirection: { value: new Vector3(-0.6, 0.65, 0.35).normalize() },
        uSurface: { value: surface },
        uClouds: { value: clouds },
        uRegional: { value: regional },
        uDetail: { value: regional },
        uDetailMix: { value: 0 },
      },
    });
    const displayMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: displayFragmentShader,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      toneMapped: true,
      uniforms: { uBackdrop: { value: null }, uOpacity: { value: 0 } },
    });
    const geometry = new PlaneGeometry(2, 2);
    const earthScene = new Scene();
    const quad = new Mesh(geometry, earthMaterial);
    quad.frustumCulled = false;
    earthScene.add(quad);
    return { earthMaterial, displayMaterial, geometry, earthScene, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1), worldEye: new Vector3(), geographicEye: new Vector3() };
  }, [surface, clouds, regional]);

  // Match the actual foreground density rather than enlarging a 640/1024 px
  // backdrop. Cap the longest edge, including tall portrait viewports.
  const [bufferWidth, bufferHeight] = earthBackdropSize(width, height, pixelRatio, gl.capabilities.maxTextureSize);
  const target = useMemo(() => {
    const buffer = new WebGLRenderTarget(bufferWidth, bufferHeight, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    buffer.texture.colorSpace = LinearSRGBColorSpace;
    buffer.texture.name = "SkyCell linear Earth backdrop";
    return buffer;
  }, [bufferWidth, bufferHeight]);
  const cache = useRef({
    target: null as WebGLRenderTarget | null,
    projection: new Matrix4(),
    world: new Matrix4(),
    eyeKm: new Vector3(Infinity, Infinity, Infinity),
    sun: new Vector3(),
    viewport: new Vector4(),
    scissor: new Vector4(),
  });
  const fadeAge = useRef(0);
  useEffect(() => () => { frame.current.earthOpaque = false; }, [frame]);
  const detailLoaded = useRef(false), detailAge = useRef(0);

  useEffect(() => {
    let alive = true;
    detailLoaded.current = false;
    detailAge.current = 0;
    resources.earthMaterial.uniforms.uDetailMix.value = 0;
    const filename = regionalFile === "regional-earth-2048.webp" ? "landsat-detail-2048.webp" : "landsat-detail.webp";
    // Detail is optional and independent of the base environment. A failed
    // detail request keeps the existing NASA regional map and the live rig.
    const texture = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/cinematic/${filename}`, loaded => {
      if (!alive) return;
      loaded.colorSpace = SRGBColorSpace;
      loaded.wrapS = loaded.wrapT = ClampToEdgeWrapping;
      loaded.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      loaded.needsUpdate = true;
      resources.earthMaterial.uniforms.uDetail.value = loaded;
      detailLoaded.current = true;
      cache.current.target = null;
      invalidate();
    }, undefined, () => { /* The existing regional map is the fallback. */ });
    return () => {
      alive = false;
      detailLoaded.current = false;
      resources.earthMaterial.uniforms.uDetail.value = regional;
      resources.earthMaterial.uniforms.uDetailMix.value = 0;
      texture.dispose();
    };
  }, [resources, regionalFile, regional, gl, invalidate]);

  useLayoutEffect(() => {
    surface.colorSpace = SRGBColorSpace;
    clouds.colorSpace = NoColorSpace;
    regional.colorSpace = SRGBColorSpace;
    for (const texture of [surface, clouds, regional]) {
      texture.wrapS = texture === regional ? ClampToEdgeWrapping : RepeatWrapping;
      texture.wrapT = ClampToEdgeWrapping;
      texture.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
    }
  }, [surface, clouds, regional, gl]);

  useLayoutEffect(() => {
    resources.displayMaterial.uniforms.uBackdrop.value = target.texture;
    invalidate();
  }, [resources, target, invalidate]);

  useEffect(() => () => { target.dispose(); }, [target]);

  useEffect(() => () => {
    cache.current.target = null;
    resources.geometry.dispose();
    resources.earthMaterial.dispose();
    resources.displayMaterial.dispose();
    // The scene/mesh are ordinary GC-owned objects. Keep the quad attached so
    // React StrictMode's simulated effect teardown can re-upload the resources.
    // useLoader owns shared texture cache entries; do not dispose them here.
  }, [resources]);

  useFrame(({ camera, invalidate }, delta) => {
    const previous = cache.current;
    const state = frame.current;
    if (detailLoaded.current && detailAge.current < .45) {
      detailAge.current = Math.min(.45, detailAge.current + (Number.isFinite(delta) ? Math.min(Math.max(delta, 0), .05) : 1 / 60));
      const t = detailAge.current / .45;
      resources.earthMaterial.uniforms.uDetailMix.value = t * t * (3 - 2 * t);
      previous.target = null;
      if (detailAge.current < .45) invalidate();
    }
    if (fadeIn && fadeAge.current < .45) {
      // This is bounded asset-loading UI, independent of paused flight time.
      // Clamp the first timestep after a long image decode/compile pause.
      const step = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), .05) : 1 / 60;
      fadeAge.current = Math.min(.45, fadeAge.current + step);
      if (fadeAge.current < .45) invalidate();
    }
    const fade = Math.min(fadeAge.current / .45, 1);
    // Alpha belongs only to the final pass, so its animation never invalidates
    // the cached Earth render target. A paused rig therefore stays still while
    // its newly available background completes this one loading transition.
    resources.displayMaterial.uniforms.uOpacity.value = fadeIn ? fade * fade * (3 - 2 * fade) : 1;
    state.earthOpaque = !fadeIn || fade >= 1;
    const flightProgress = state.flightProgress ?? state.progress;
    resources.worldEye.setFromMatrixPosition(camera.matrixWorld);
    sampleGeographicObserver(flightProgress, state.altitudeKm, resources.worldEye, resources.geographicEye);
    // Wind follow moves the camera by centimetres, which is sub-pixel against
    // a globe kilometres away. Preserve the cached backdrop until translation
    // exceeds 2 m or ray direction/lens changes by about a quarter target pixel.
    // Spatial clouds still render their genuine foreground parallax each frame.
    const rotationTolerance = .5 / Math.max(bufferHeight * Math.abs(camera.projectionMatrix.elements[5]), 1);
    const projectionTolerance = .5 / Math.max(bufferWidth, bufferHeight);
    if (previous.target === target
      && previous.eyeKm.distanceToSquared(resources.geographicEye) < .000004
      && previous.sun.equals(state.sunDirection)
      && closeProjection(previous.projection, camera.projectionMatrix, projectionTolerance)
      && closeRotation(previous.world, camera.matrixWorld, rotationTolerance)) return;

    const uniforms = resources.earthMaterial.uniforms;
    uniforms.uProjectionInverse.value.copy(camera.projectionMatrixInverse);
    uniforms.uCameraRotation.value.setFromMatrix4(camera.matrixWorld);
    uniforms.uEyeKm.value.copy(resources.geographicEye);
    uniforms.uSunDirection.value.copy(state.sunDirection);
    if (uniforms.uSunDirection.value.lengthSq() < 0.000001) uniforms.uSunDirection.value.set(0, 1, 0);
    uniforms.uSunDirection.value.normalize();

    const previousTarget = gl.getRenderTarget();
    const previousScissorTest = gl.getScissorTest();
    const previousXr = gl.xr.enabled;
    gl.getViewport(previous.viewport);
    gl.getScissor(previous.scissor);
    try {
      gl.xr.enabled = false;
      gl.setRenderTarget(target);
      gl.setScissorTest(false);
      gl.render(resources.earthScene, resources.camera);
    } finally {
      gl.setRenderTarget(previousTarget);
      gl.setViewport(previous.viewport);
      gl.setScissor(previous.scissor);
      gl.setScissorTest(previousScissorTest);
      gl.xr.enabled = previousXr;
    }
    previous.target = target;
    previous.projection.copy(camera.projectionMatrix);
    previous.world.copy(camera.matrixWorld);
    previous.eyeKm.copy(resources.geographicEye);
    previous.sun.copy(state.sunDirection);
  }, 0);

  return <mesh
    geometry={resources.geometry}
    material={resources.displayMaterial}
    dispose={null}
    frustumCulled={false}
    renderOrder={-1000}
  />;
}
