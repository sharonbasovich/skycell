import { useMemo, useRef, useEffect, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, MathUtils, Mesh, ShaderMaterial } from "three";
import type { CinematicFrame } from "./cinematicTypes";
import { createFlightDynamicsPose, sampleFlightDynamics } from "./flightDynamics";
import { ANTENNA_TIP } from "./cinematicCamera";

// A diagram of the outgoing signal. The origin follows the physical antenna,
// while the radiating wavefronts are drawn in its camera-facing plane.
export default function RadioField({ frame }: {frame:MutableRefObject<CinematicFrame>}) {
  const node = useRef<Mesh>(null);
  const pose = useMemo(createFlightDynamicsPose,[]);
  const material = useMemo(()=>new ShaderMaterial({
    transparent: true, depthWrite:false, blending:AdditiveBlending,
    uniforms: { t:{value:0}, gain:{value:0} },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec2 p;
      uniform float t;
      uniform float gain;
      void main(){
        float d = length(p);
        float spread = d * 3.3 - t;
        float crest = abs(fract(spread)-.5);
        float antiAlias = max(fwidth(spread),.002);
        float wave = 1.-smoothstep(.0015,.0035 + antiAlias,crest);
        float rim = exp(-crest*16.)*.23;
        float fade = smoothstep(.0,.13,d)*(1.-smoothstep(.28,1.,d));
        float a = (wave*.72 + rim)*fade;
        float glint = exp(-45.*d) + exp(-105.*abs(p.y)-7.*abs(p.x))*.6;
        vec3 hue = mix(vec3(1.,.63,.35),vec3(.36,.69,1.),smoothstep(.02,.38,d));
        gl_FragColor = vec4(hue,(a+glint)*gain);
        #include <colorspace_fragment>
      }
    `,
  }),[]);
  useEffect(()=>()=>material.dispose(),[material]);
  useFrame(({camera})=>{
    const state=frame.current,mesh=node.current;
    if (!mesh) return;
    const p=state.progress;
    const fade=MathUtils.smoothstep(p,.536,.58)*(1-MathUtils.smoothstep(p,.692,.751));
    mesh.visible=fade>.001;
    if(!mesh.visible) return;
    sampleFlightDynamics(state.flightProgress??p,state.elapsedSeconds,pose,state.scrollSuspensionVector3);
    mesh.position.set(...ANTENNA_TIP).applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition);
    if (state.recordingTranslationVector3) mesh.position.add(state.recordingTranslationVector3);
    mesh.quaternion.copy(camera.quaternion);
    material.uniforms.gain.value=fade;
    material.uniforms.t.value=state.elapsedSeconds*.69+p*7.;
  });
  return <mesh ref={node} material={material} renderOrder={6} frustumCulled={false}>
    <planeGeometry args={[3.5,3.5]} />
  </mesh>;
}
