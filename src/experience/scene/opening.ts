import { MathUtils, Vector3 } from "three";
import type { CinematicCameraSample } from "./cinematicCamera";
import type { FlightDynamicsPose } from "./flightDynamics";
import { createPayloadRevealAnchors, samplePayloadRevealAnchors } from "./PayloadReveal";

export const OPENING_SECONDS = 3.65;
export function titleCue(portrait: boolean) {
  // On a phone the balloon enters through the headline's final position.
  // Wait until its upper edge clears both the heading and description.
  return portrait ? .91 : .88;
}
const ease = MathUtils.smootherstep;

/** The archive only gates the shots that position the rig on a recorded fix.
 * Optional resources resolve through the same path on explicit fallback. */
export function canExposeFlight(progress: number, rig: boolean, lighting: boolean, earth: boolean, recording: boolean) {
  return rig && lighting && earth && (progress < .69 || progress >= .985 || recording);
}

/** Once the rendered shot is visible its duration is independent of GPU
 * frame rate. Exclude hidden/paused intervals at the frame owner. */
export function advanceOpening(t: number, delta: number, skip: boolean) {
  const step = Math.max(0, Number.isFinite(delta) ? delta : 0);
  return Math.min(1, t + step / (skip ? .38 : OPENING_SECONDS));
}

export function openingHardware(t: number) {
  // Run the existing inspection backwards. The modules land before the
  // cap descends. The train uses the cap's actual moving recovery loop.
  return MathUtils.lerp(.49, .36, ease(t, .165, .62));
}

export function createOpening() {
  return {
    anchors: createPayloadRevealAnchors(), chip: new Vector3(), offset: new Vector3(),
    elapsed: 0, skip: false, titled: false,
  };
}

/** Continuous dolly in metres. Follow the flight computer in payload-local
 * coordinates, then the closed case, then the live wind-driven midpoint.
 * At the end the normal camera owns every parameter, including view offset. */
export function composeOpening(
  t: number, aspect: number, pose: FlightDynamicsPose,
  position: Vector3, target: Vector3, lens: CinematicCameraSample,
  scratch: ReturnType<typeof createOpening>,
) {
  if (t >= 1) return;
  const { chip, offset, anchors } = scratch;
  samplePayloadRevealAnchors(openingHardware(t), anchors);
  const caseWeight = ease(t, .13, .455);
  chip.copy(anchors.compute);
  chip.x -= .006; chip.y += .009; chip.z -= .008;
  chip.multiplyScalar(1 - caseWeight);
  chip.y += .045 * caseWeight;
  chip.applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition);

  offset.subVectors(position, target);
  const distance = offset.length();
  const portrait = 1 - MathUtils.smoothstep(aspect, .52, 1.2);
  const macroDistance = .15 + .08 * portrait;
  const shoulder = .56 * ease(t, 0, .58) + .44 * ease(t, .49, 1);
  const radius = macroDistance * Math.pow(distance / macroDistance, shoulder);
  const follow = ease(t, .52, 1);
  const yaw = MathUtils.lerp(.77 - .55 * ease(t, 0, .55), Math.atan2(offset.x, offset.z), follow);
  const pitch = MathUtils.lerp(.54 + .23 * ease(t, .05, .36) - .31 * ease(t, .37, .64),
    Math.asin(MathUtils.clamp(offset.y / distance, -1, 1)), follow);
  // Anchor the camera to the case until the frame can actually contain the
  // tether. Interpolating the look point linearly would lose the enclosure.
  const anchorDistance = Math.min(1.6, distance * .5);
  target.lerp(chip, 1 - MathUtils.clamp((radius - anchorDistance) / (distance - anchorDistance), 0, 1));
  const horizontal = radius * Math.cos(pitch);
  position.set(Math.sin(yaw) * horizontal, Math.sin(pitch) * radius, Math.cos(yaw) * horizontal).add(target);
  lens.fov = MathUtils.lerp(34 + 6 * portrait, lens.fov, follow);
  const place = ease(t, .515, .925);
  lens.screenX = MathUtils.lerp(.5, lens.screenX, place);
  lens.screenY = MathUtils.lerp(.54, lens.screenY, place);
}
