import { separatePins, type Instrument, type InstrumentPin } from "./hardware";
import { createPayloadRevealAnchors, samplePayloadRevealAnchors } from "./scene/PayloadReveal";
import RadioField from "./scene/RadioField";
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import type { MotionValue } from "framer-motion";
import { ACESFilmicToneMapping, DirectionalLight, Euler, MathUtils, Object3D, PerspectiveCamera, PMREMGenerator, Vector3 } from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import CinematicEarth from "./scene/CinematicEarth";
import CinematicTrain from "./scene/CinematicTrain";
import FlightClouds from "./scene/FlightClouds";
import { fitInspection, followTime, pinOpacity, recordingFollow, recordingWeight, sampleCinematicCamera, storyFlightProgress } from "./scene/cinematicCamera";
import { createFlightDynamicsPose, createScrollSuspension, sampleFlightDynamics, stepScrollSuspension, type FlightDynamicsPose } from "./scene/flightDynamics";
import { createRecordingPlaybackSample, recordingPhase, sampleRecordingPlayback } from "./scene/recordingPlayback";
import RecordedTrajectory from "./scene/RecordedTrajectory";
import ProgressiveSky from "./scene/ProgressiveSky";
import type { ProcessedTrajectoryData } from "@/utils/csvDataUtils";
import type { CinematicFrame, FlightStage } from "./scene/cinematicTypes";
import type { FlightAssets } from "./flightAssets";
import { advanceOpening, canExposeFlight, composeOpening, createOpening, openingHardware, titleCue } from "./scene/opening";

interface Props {
  assets: FlightAssets;
  opening: boolean;
  skipOpening: boolean;
  orbit: MotionValue<number>;
  inspection: Instrument | null;
  pin: React.RefObject<HTMLDivElement>;
  projections: React.MutableRefObject<InstrumentPin[]>;
  progress: MotionValue<number>;
  presentedProgress: MotionValue<number>;
  active: boolean;
  archive: ProcessedTrajectoryData | null;
  archiveError: boolean;
  pointer: React.MutableRefObject<{ x: number; y: number }>;
  onStage: (stage: FlightStage) => void;
  onFailure: (error?: Error) => void;
}
function translatePose(pose: FlightDynamicsPose, offset: Vector3) {
  pose.balloonPosition.add(offset); pose.payloadPosition.add(offset);
  pose.neck.add(offset); pose.loop.add(offset); pose.midpoint.add(offset);
}
class SceneBoundary extends Component<{ children: ReactNode; onFailure: (error?: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error("SkyCell flight scene failed:", error); this.props.onFailure(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

function EnvironmentLighting({ url, onReady }: { url: string; onReady: () => void }) {
  const { gl, scene, invalidate } = useThree();
  const hdr = useLoader(RGBELoader, url);
  useLayoutEffect(() => {
    const generator = new PMREMGenerator(gl), environment = generator.fromEquirectangular(hdr), previous = scene.environment;
    scene.environment = environment.texture;
    scene.environmentIntensity = .45;
    scene.environmentRotation = new Euler(0, -Math.PI / 2, 0);
    generator.dispose(); onReady(); invalidate();
    return () => { scene.environment = previous; environment.dispose(); };
  }, [gl, scene, hdr, invalidate, onReady]);
  return null;
}

function World({ orbit, progress, presentedProgress, active, archive, pointer, pin, projections, inspection: selected, onStage, onFailure, wrapper, assets, opening, skipOpening, archiveError }: Props & { wrapper: React.RefObject<HTMLDivElement> }) {
  const { gl, camera, size, invalidate } = useThree();
  const current = useRef(MathUtils.clamp(progress.get(), 0, 1));
  const running = useRef(false);
  const wakeUntil = useRef(0);
  const idleTimer = useRef<number>();
  const wake = useCallback(() => {
    wakeUntil.current=performance.now()+320;
    window.clearTimeout(idleTimer.current);
    if (active) invalidate();
  },[active,invalidate]);
  useEffect(() => {
    wake();
    const cancelOrbit=orbit.on("change",wake);
    const onMove=(event:PointerEvent)=>{if(event.pointerType==="mouse") wake();};
    window.addEventListener("pointermove",onMove,{passive:true});
    return () => {
      cancelOrbit();
      window.clearTimeout(idleTimer.current);
      window.removeEventListener("pointermove",onMove);
    };
  },[orbit,wake,selected]);
  const ready = useRef(false);
  const rigMounted = useRef(false), rigFrames = useRef(0);
  const handleRigReady = useCallback(() => { rigMounted.current = true; rigFrames.current = 0; invalidate(); }, [invalidate]);
  const count = useRef(0);
  const timings = useRef({ samples: new Float32Array(120), count: 0 });
  const frame = useRef<CinematicFrame>({ progress: current.current, altitudeKm: 8, elapsedSeconds: 0, sunDirection: new Vector3(-.13,.51,-.85).normalize() });
  const launch = useMemo(createOpening, []);
  const earthReady = useCallback(() => { frame.current.earthReady = true; invalidate(); }, [invalidate]);
  const lightReady = useCallback(() => { frame.current.lightingReady = true; invalidate(); }, [invalidate]);
  const vectors = useMemo(() => ({ position: new Vector3(), look: new Vector3(), scratch: new Vector3(), offset: new Vector3(), right: new Vector3(), recordingOffset: new Vector3(), recording: createRecordingPlaybackSample(), suspension: createScrollSuspension(), pose: createFlightDynamicsPose(), cameraPose: createFlightDynamicsPose(), lightTarget: new Object3D() }), []);
  const keyLight = useRef<DirectionalLight>(null);
  const pointerLook = useRef({ x: 0, y: 0 });
  const focus = useMemo(()=>({
    active:0, anchors:createPayloadRevealAnchors(), local:new Vector3(), world:new Vector3(), axis:new Vector3(0,1,0),
  }), []);
  const sample = useMemo(() => ({ fov: 30, altitudeKm: 8, shot: 0, screenX: .72, screenY: .5 }), []);
  const gpuRenderer = useMemo(() => {
    if (!import.meta.env.DEV) return "WebGL2";
    const context = gl.getContext();
    const debug = context.getExtension("WEBGL_debug_renderer_info");
    return debug ? String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "WebGL2";
  }, [gl]);

  useEffect(() => {
    const lost = (event: Event) => { event.preventDefault(); onFailure?.(new Error("WebGL context lost")); };
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => gl.domElement.removeEventListener("webglcontextlost", lost);
  }, [gl, onFailure]);
  useEffect(() => {
    current.current = MathUtils.clamp(progress.get(), 0, 1);
    running.current = false;
    invalidate();
    return progress.on("change", (value) => {
      current.current = MathUtils.clamp(value, 0, 1);
      wake();
    });
  }, [progress, active, invalidate, wake]);
  useFrame((_, delta) => {
    const playing = active && ready.current;
    const portraitComposition = size.width <= 700 || size.width / size.height < .95;
    const incoming = current.current;
    const settled = canExposeFlight(incoming, rigMounted.current, Boolean(frame.current.lightingReady),
      Boolean(frame.current.earthReady), Boolean(archive) || archiveError);
    if (!ready.current) {
      // Warm the closed rig first, then the cutaway. Both must have rendered
      // before the curtain falls, otherwise the lid can hitch on first use.
      launch.elapsed = !opening || skipOpening || incoming > .0001 || rigFrames.current === 0 ? 1 : 0;
    }
    if (import.meta.env.DEV && playing && running.current) {
      const timing = timings.current;
      timing.samples[timing.count % timing.samples.length] = delta * 1000;
      timing.count++;
    }
    // After idle/visibility changes, use a normal first timestep. Wall time
    // spent away must never become a large first-frame camera or wind jump.
    const visibleSeconds = running.current && playing ? delta : 1 / 60;
    // Only the wind/suspension integrator needs bounded timesteps.
    const dt = Math.min(visibleSeconds, .075);
    running.current = playing;
    if (playing) frame.current.elapsedSeconds += dt;
    if (playing && launch.elapsed < 1) {
      if (incoming > .0001 || skipOpening) launch.skip = true;
      launch.elapsed = advanceOpening(launch.elapsed, visibleSeconds, launch.skip);
      if (launch.elapsed >= 1) onStage("live");
      else if (!launch.titled && launch.elapsed >= titleCue(portraitComposition)) {
        launch.titled = true;
        onStage("arriving");
      }
    }
    const t = launch.elapsed;
    frame.current.openingHardware = t < .62 ? openingHardware(t) : undefined;
    // Let native scroll continue. Accelerate to the user's current position
    // once the dolly has reached its landing instead of replaying from zero.
    const p = incoming * MathUtils.smootherstep(t, .55, 1);
    const f = storyFlightProgress(p);
    frame.current.flightProgress = f;
    sampleFlightDynamics(f, frame.current.elapsedSeconds, vectors.pose);
    const inspection = p > .25 && p < .80;
    // A wide following shot trails the envelope slightly. Inspection instead
    // follows the actual payload, so small details remain readable in motion.
    const cameraTime = followTime(p, frame.current.elapsedSeconds);
    sampleFlightDynamics(f, cameraTime, vectors.cameraPose);
    sampleCinematicCamera(p, portraitComposition, vectors.position, vectors.look, sample, vectors.cameraPose, vectors.scratch);
    vectors.right.subVectors(vectors.look, vectors.position).cross(vectors.scratch.set(0, 1, 0)).setY(0).normalize();
    if (archive?.points.length) sampleRecordingPlayback(archive, recordingPhase(p), vectors.recording);
    const follow = archive?.points.length ? recordingFollow(p) : 0;
    const projectedX = follow ? (vectors.offset.copy(vectors.recording.position).project(camera).x + 1) * .5 : sample.screenX;
    const routeScreenX = MathUtils.lerp(sample.screenX, projectedX, follow);
    const scrollOffset = stepScrollSuspension(vectors.suspension, routeScreenX, vectors.right, playing ? dt : 0, !inspection);
    frame.current.scrollSuspensionVector3 = scrollOffset;
    sampleFlightDynamics(f, frame.current.elapsedSeconds, vectors.pose, scrollOffset);
    sampleFlightDynamics(f, cameraTime, vectors.cameraPose, scrollOffset);
    vectors.recordingOffset.set(0, 0, 0);
    if (archive?.points.length) {
      const routeWeight = recordingWeight(p);
      vectors.recordingOffset.copy(vectors.recording.position).sub(vectors.pose.balloonPosition).multiplyScalar(routeWeight);
      translatePose(vectors.pose, vectors.recordingOffset);
      translatePose(vectors.cameraPose, vectors.recordingOffset);
    }
    frame.current.recordingTranslationVector3 = vectors.recordingOffset;
    sampleCinematicCamera(p, portraitComposition, vectors.position, vectors.look, sample, vectors.cameraPose, vectors.scratch);
    // Keep pointer parallax separate from absolute scroll position. During
    // inspection aim at the actual wind-transformed board in the GLB cutaway.
    pointerLook.current.x = MathUtils.damp(pointerLook.current.x, pointer.current.x, 5.5, dt);
    pointerLook.current.y = MathUtils.damp(pointerLook.current.y, pointer.current.y, 5.5, dt);
    const inspectWeight = MathUtils.smoothstep(p,.395,.426) * (1-MathUtils.smoothstep(p,.515,.545));
    focus.active = MathUtils.damp(focus.active,selected ? 1:0,8.8,dt);
    const focusAmount = focus.active * inspectWeight;
    if (inspectWeight > 0) samplePayloadRevealAnchors(p,focus.anchors);
    if (focusAmount > .001) {
      if (selected) {
        const target = focus.anchors[selected];
        focus.local.lerp(target,1-Math.exp(-dt*12));
      }
      focus.world.copy(focus.local).applyQuaternion(vectors.pose.payloadQuaternion).add(vectors.pose.payloadPosition);
      vectors.offset.subVectors(vectors.position,vectors.look);
      vectors.look.lerp(focus.world,focusAmount*.67);
      vectors.offset.multiplyScalar(1-focusAmount*(portraitComposition ? .19 : .25));
      vectors.offset.applyAxisAngle(focus.axis,-.34*focusAmount);
      vectors.position.copy(vectors.look).add(vectors.offset);
    }
    const angle = MathUtils.clamp(orbit.get(),-65,65);
    if (inspectWeight>0 && angle!==0) {
      vectors.offset.subVectors(vectors.position,vectors.look)
        .applyAxisAngle(focus.axis,-MathUtils.degToRad(angle)*inspectWeight);
      vectors.position.copy(vectors.look).add(vectors.offset);
    }
    const hover = (1-MathUtils.smoothstep(p,.73,.8)) + MathUtils.smoothstep(p,.965,1);
    if (hover > 0) {
      // Translate the framing subtly on wide shots. Moving the view offset
      // avoids dragging the tether away from either of its attachment points.
      const close = MathUtils.smoothstep(p,.245,.31)*(1-MathUtils.smoothstep(p,.69,.77));
      vectors.offset.subVectors(vectors.position, vectors.look).applyAxisAngle(focus.axis,pointerLook.current.x*(.019+.16*close)*hover);
      vectors.offset.y += pointerLook.current.y * (.058+.024*close)*hover;
      vectors.position.copy(vectors.look).add(vectors.offset);
      sample.screenX -= pointerLook.current.x*hover*.009;
      sample.screenY -= pointerLook.current.y*hover*.007;
    }
    if (t < 1) composeOpening(t, size.width / size.height, vectors.pose, vectors.position, vectors.look, sample, launch);
    camera.position.copy(vectors.position);
    camera.lookAt(vectors.look);
    camera.updateMatrixWorld();
    const exteriorWeight = MathUtils.smootherstep(p, .25, .30) * (1 - MathUtils.smootherstep(p, .365, .395));
    if (inspectWeight > 0 || exteriorWeight > 0) {
      const crop = Math.max(0, (size.height - window.innerHeight) / 2);
      fitInspection(camera.matrixWorldInverse, sample, vectors.pose, size.width, size.height, inspectWeight || exteriorWeight, vectors.scratch, crop, exteriorWeight > 0);
    }
    const perspective = camera as PerspectiveCamera;
    perspective.fov = sample.fov;
    const screenX = sample.screenX;
    const screenY = sample.screenY;
    perspective.setViewOffset(size.width, size.height, -(screenX - .5) * size.width, -(screenY - .5) * size.height, size.width, size.height);
    perspective.updateProjectionMatrix();
    // Keep the DOM targets and pointer hit test on the same rendered frame.
    const pins = pin.current;
    if (pins && inspectWeight > 0) {
      for (const target of projections.current) {
        const projected = vectors.scratch.copy(focus.anchors[target.instrument])
          .applyQuaternion(vectors.pose.payloadQuaternion).add(vectors.pose.payloadPosition).project(camera);
        target.anchorX = (projected.x + 1) * size.width * .5;
        target.anchorY = (1 - projected.y) * size.height * .5;
      }
      separatePins(projections.current);
      for (let i = 0; i < projections.current.length; i++) {
        const target = projections.current[i];
        const marker = pins.children[i] as HTMLElement;
        marker.style.transform = `translate3d(${target.x}px,${target.y}px,0)`;
        const dx = target.anchorX - target.x, dy = target.anchorY - target.y;
        const length = Math.hypot(dx,dy);
        const leader = marker.firstElementChild as HTMLElement;
        leader.hidden = length < 7;
        if (!leader.hidden) leader.style.transform = `rotate(${Math.atan2(dy,dx)}rad) scaleX(${length})`;
      }
      pins.style.opacity = String(pinOpacity(p));
    }
    frame.current.progress = p;
    if (rigMounted.current) presentedProgress.set(p);
    frame.current.altitudeKm = sample.altitudeKm;
    vectors.lightTarget.position.copy(vectors.pose.payloadPosition);
    if (keyLight.current) keyLight.current.position.copy(vectors.pose.payloadPosition).addScaledVector(frame.current.sunDirection, 80);
    count.current++;
    if (wrapper.current && import.meta.env.DEV && count.current % 15 === 0) {
      const node = wrapper.current;
      if (!node.dataset.gpuRenderer) node.dataset.gpuRenderer = gpuRenderer;
      node.dataset.renderCount = String(count.current);
      node.dataset.sceneStage = String(sample.shot);
      node.dataset.sceneProgress = p.toFixed(5);
      node.dataset.sceneTime = frame.current.elapsedSeconds.toFixed(5);
      node.dataset.playing = String(playing);
      node.dataset.balloonCount = "1";
      node.dataset.payloadPosition = `${vectors.pose.payloadPosition.x.toFixed(4)},${vectors.pose.payloadPosition.y.toFixed(4)},${vectors.pose.payloadPosition.z.toFixed(4)}`;
      node.dataset.balloonPosition = `${vectors.pose.balloonPosition.x.toFixed(4)},${vectors.pose.balloonPosition.y.toFixed(4)},${vectors.pose.balloonPosition.z.toFixed(4)}`;
      node.dataset.tetherAngle = MathUtils.radToDeg(Math.acos(MathUtils.clamp(vectors.pose.tetherDirection.y, -1, 1))).toFixed(3);
      node.dataset.scrollLag = scrollOffset.length().toFixed(4);
      node.dataset.recordingPhase = recordingPhase(p).toFixed(5);
      node.dataset.recordingEstimated = String(vectors.recording.estimated);
      node.dataset.cameraPosition = `${camera.position.x.toFixed(5)},${camera.position.y.toFixed(5)},${camera.position.z.toFixed(5)}`;
      node.dataset.cameraTarget = `${vectors.look.x.toFixed(5)},${vectors.look.y.toFixed(5)},${vectors.look.z.toFixed(5)}`;
      if (count.current === 3 || count.current % 45 === 0) {
        node.dataset.drawCalls = String(gl.info.render.calls);
        node.dataset.triangles = String(gl.info.render.triangles);
        node.dataset.geometries = String(gl.info.memory.geometries);
        node.dataset.textures = String(gl.info.memory.textures);
        const timing = timings.current;
        if (timing.count >= 30) {
          const ordered = Array.from(timing.samples.slice(0, Math.min(timing.count, timing.samples.length))).sort((a, b) => a - b);
          node.dataset.frameMedianMs = ordered[Math.floor(ordered.length * .5)].toFixed(2);
          node.dataset.frameP95Ms = ordered[Math.floor(ordered.length * .95)].toFixed(2);
        }
      }
    }
    if (!ready.current && settled && active) {
      if (++rigFrames.current > 2) {
        ready.current = true;
        if (wrapper.current) wrapper.current.dataset.rigReadyMs = performance.now().toFixed(1);
        onStage(t < 1 ? "opening" : "live");
      }
      invalidate();
    }
    window.clearTimeout(idleTimer.current);
    if (playing) {
      // Keep wind alive at rest without spending a frame per display tick.
      // Scroll, rotation, focus and pointer events invalidate immediately.
      if (t < 1 || performance.now()<wakeUntil.current) invalidate();
      else idleTimer.current=window.setTimeout(()=>invalidate(), 33);
    }
  }, -1);
  return <>
    <ProgressiveSky frame={frame} />
    <CinematicEarth frame={frame} assets={assets} onReady={earthReady} />
    <SceneBoundary onFailure={lightReady}>
      <Suspense fallback={null}><EnvironmentLighting url={assets.lighting} onReady={lightReady} /></Suspense>
    </SceneBoundary>
    <primitive object={vectors.lightTarget} />
    <hemisphereLight args={["#b5d0ff","#1a3c81",.64]} />
    <directionalLight position={[-8,13,8]} target={vectors.lightTarget} color="#d8edff" intensity={.64} />
    <directionalLight ref={keyLight} target={vectors.lightTarget} intensity={3.85} color="#ffdfb3" castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-.85} shadow-camera-right={.85} shadow-camera-top={.85} shadow-camera-bottom={-.85} shadow-camera-near={1} shadow-camera-far={120} shadow-bias={-.0001} shadow-normalBias={.0006} />
    <Suspense fallback={null}><CinematicTrain frame={frame} onReady={handleRigReady} /></Suspense>
    <FlightClouds frame={frame} />
    <RadioField frame={frame} />
    <RecordedTrajectory frame={frame} data={archive} />
  </>;
}

export default function AscentScene(props: Props) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [state, setState] = useState("loading");
  const { onStage, onFailure } = props;
  const ready = useCallback((stage: FlightStage) => { setState("ready"); onStage(stage); }, [onStage]);
  const failed = useCallback((error?: Error) => {
    const failure = error ?? new Error("WebGL scene unavailable");
    if (wrapper.current) wrapper.current.dataset.sceneError = failure.message;
    setState("error"); onFailure?.(failure);
  }, [onFailure]);
  return <div ref={wrapper} data-scene-state={state} data-render-backend="webgl2" aria-hidden="true" style={{ position:"absolute", inset:0, width:"100%", height:"100%", pointerEvents:"none" }}>
    <SceneBoundary onFailure={failed}>
      <Canvas shadows dpr={[1, 1.25]} frameloop="demand" camera={{ position:[5.8,3.6,13.5], fov:30, near:.05, far:160 }} gl={{ alpha:false, antialias:true, powerPreference:"high-performance", toneMapping:ACESFilmicToneMapping, toneMappingExposure:.9 }} fallback={<span>A single balloon carrying the SkyCell payload above the clouds.</span>} style={{ width:"100%", height:"100%" }}>
        <World {...props} onStage={ready} onFailure={failed} wrapper={wrapper} />
      </Canvas>
    </SceneBoundary>
  </div>;
}
