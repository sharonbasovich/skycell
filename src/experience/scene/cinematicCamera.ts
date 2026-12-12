import { MathUtils, Vector3, type Matrix4 } from "three";
import type { FlightDynamicsPose } from "./flightDynamics";
import { recordingPhase } from "./recordingReadout";

export { STORY_STOPS } from "../storyTiming";
const RECORDING_APPROACH_START = .69;
const RECORDING_HOLD_START = .815;
const HOLDS = [[0, .055], [.125, .205], [.300, .365], [.425, .505], [.570, RECORDING_APPROACH_START], [RECORDING_HOLD_START, .95], [.985, 1]] as const;
const UP = new Vector3(0, 1, 0);
export const ANTENNA_TIP = [-.727, .012, -.019] as const;

// The camera follows the train on departure, then the recording. Move the
// train into the first fix during that handoff and hold through the last fix.
export function recordingWeight(p: number) {
  return MathUtils.smootherstep(p, .711, .787) * (1 - MathUtils.smootherstep(p, .961, .985));
}
export function recordingOpacity(p: number) {
  return MathUtils.smootherstep(p, .768, .809) * (1 - MathUtils.smootherstep(p, .950, .964));
}

/** The detail camera settles onto the vehicle before inspection, then
 * gradually trails the moving balloon again over the recorded route. */
export function followTime(p: number, elapsed: number) {
  const approach = 1 - MathUtils.smootherstep(p, .205, .29);
  const depart = MathUtils.smootherstep(p, .785, .825);
  return Math.max(0, elapsed - .32 * (approach + depart));
}

export function recordingFollow(p: number) {
  return MathUtils.smootherstep(p, .78, .799) * (1 - MathUtils.smootherstep(p, .95, .97));
}

export function pinOpacity(p: number) {
  return MathUtils.smootherstep(p, .411, .434) * (1 - MathUtils.smootherstep(p, .496, .512));
}

// Conservative shell and lifted lid extents in the payload's local frame.
// Reuse the corners across frames instead of traversing the detailed rig.
const cutaway = [new Vector3(-.03, .415, -.153)];
const exterior = [new Vector3(...ANTENNA_TIP), new Vector3(-.03, .185, -.018)];
for (const x of [-.285, .285]) {
  for (const y of [-.105,.1]) for (const z of [-.121,.121]) exterior.push(new Vector3(x,y,z));
  for (const y of [-.105,.077]) for (const z of [-.121,.121]) cutaway.push(new Vector3(x,y,z));
  for (const y of [.262,.342]) for (const z of [-.237,.01]) cutaway.push(new Vector3(x,y,z));
}

/** Keep the rotated shell in shot without shrinking every pose to the size
 * of the worst case. Apply after focus, wind, drag and pointer parallax. */
export function fitInspection(
  view: Matrix4, sample: CinematicCameraSample, pose: FlightDynamicsPose,
  width: number, height: number, weight: number, point: Vector3, crop = 0, closed = false,
) {
  if (weight <= 0 || width <= 0 || height <= 0) return;
  const upright = width <= 700 || width / height < .95;
  const left = upright ? 14 : width*.446;
  const right = width - Math.max(closed ? 19 : 14, width*.032);
  const top = crop + (upright ? Math.max(215, (height-2*crop)*.35) : height <= 530 ? 58 : 78);
  const bottom = height - crop - (upright ? 133 : height <= 530 ? 53 : 68);
  if (bottom-top < 80 || right-left < 80) return;
  const tangent = Math.tan(MathUtils.degToRad(sample.fov)*.5);
  const focal = height / (2*tangent);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const corner of closed ? exterior : cutaway) {
    point.copy(corner).applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition).applyMatrix4(view);
    const x = -point.x * focal / point.z, y = point.y * focal / point.z;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const scale = Math.min(1, (right-left)/(maxX-minX), (bottom-top)/(maxY-minY));
  const cx = MathUtils.clamp(sample.screenX*width, left-minX*scale, right-maxX*scale);
  const cy = MathUtils.clamp(sample.screenY*height, top-minY*scale, bottom-maxY*scale);
  sample.screenX = MathUtils.lerp(sample.screenX, cx/width, weight);
  sample.screenY = MathUtils.lerp(sample.screenY, cy/height, weight);
  sample.fov = MathUtils.radToDeg(2*Math.atan(tangent/MathUtils.lerp(1,scale,weight)));
}
export interface CinematicCameraSample { fov: number; altitudeKm: number; shot: number; screenX: number; screenY: number }
type Anchor = "flight" | "payload" | "inside" | "radio" | "recording";
interface Shot { anchor: Anchor; offset: [number, number, number]; fov: number; x: number; y: number }
const DESKTOP: Shot[] = [
  { anchor: "flight", offset: [4.9, .11, 12.6], fov: 32, x: .726, y: .56 },
  { anchor: "flight", offset: [8.5, 2.5, 10.65], fov: 33, x: .265, y: .55 },
  { anchor: "payload", offset: [.98, .58, 1.38], fov: 34, x: .77, y: .53 },
  { anchor: "inside", offset: [.72, .83, 1.12], fov: 37, x: .72, y: .55 },
  { anchor: "radio", offset: [-2.16, 1.12, 3.61], fov: 32, x: .70, y: .54 },
  { anchor: "recording", offset: [62, 24, 10], fov: 35, x: .692, y: .428 },
  { anchor: "flight", offset: [4.8, .5, 13.6], fov: 32, x: .735, y: .55 },
];
const MOBILE: Shot[] = [
  { anchor: "flight", offset: [5.5, .54, 18.5], fov: 40, x: .64, y: .665 },
  { anchor: "flight", offset: [7.1, 2.4, 19.2], fov: 40, x: .30, y: .43 },
  { anchor: "payload", offset: [1.18, .71, 1.91], fov: 45, x: .60, y: .64 },
  { anchor: "inside", offset: [.96, 1.11, 1.80], fov: 45, x: .54, y: .61 },
  { anchor: "radio", offset: [-2.8, 1.4, 5.4], fov: 43, x: .56, y: .64 },
  { anchor: "recording", offset: [62, 24, 10], fov: 47, x: .50, y: .47 },
  { anchor: "flight", offset: [5.2, 2.4, 18.3], fov: 41, x: .61, y: .60 },
];
const ease = (value: number) => { const t = MathUtils.clamp(value, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
export function storyFlightProgress(progress: number): number {
  const p = Number.isNaN(progress) ? 0 : MathUtils.clamp(progress, 0, 1);
  return .7 * ease(p / .26) + .3 * ease((p - .54) / .12);
}
function anchorPosition(kind: Anchor, f: number, pose: FlightDynamicsPose | undefined, out: Vector3) {
  if (kind === "recording") return out.set(0, 27.5, -25);
  if (kind === "flight") return pose ? out.copy(pose.midpoint) : out.set(0, 2.05 + 28 * f, 0);
  out.set(kind === "radio" ? -.20 : 0, kind === "inside" ? .13 : .035, 0);
  if (pose) out.applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition);
  else out.y += 28 * f;
  return out;
}
/** One reversible camera journey through the same moving vehicle and its evidence. */
export function sampleCinematicCamera(
  progress: number, narrow: boolean, positionOut: Vector3, targetOut: Vector3,
  sampleOut: CinematicCameraSample = { fov: 32, altitudeKm: 8, shot: 0, screenX: .72, screenY: .54 },
  pose?: FlightDynamicsPose, scratch: Vector3 = new Vector3(),
): CinematicCameraSample {
  const p = Number.isNaN(progress) ? 0 : MathUtils.clamp(progress, 0, 1), shots = narrow ? MOBILE : DESKTOP, f = storyFlightProgress(p);
  let fromIndex = shots.length - 1, toIndex = fromIndex, blend = 0;
  for (let i = 0; i < HOLDS.length - 1; i++) {
    if (p <= HOLDS[i][1]) { fromIndex = toIndex = i; break; }
    if (p < HOLDS[i + 1][0]) { fromIndex = i; toIndex = i + 1; blend = ease((p - HOLDS[i][1]) / (HOLDS[i + 1][0] - HOLDS[i][1])); break; }
  }
  const from = shots[fromIndex], to = shots[toIndex];
  anchorPosition(from.anchor, f, pose, targetOut);
  anchorPosition(to.anchor, f, pose, scratch);
  // Start by widening around the moving tether. Panning to the centre of
  // the route too early sends the balloon past the edge of a phone.
  const entering = from.anchor === "radio" && to.anchor === "recording";
  const leaving = from.anchor === "recording" && to.anchor === "flight";
  if (entering && pose) targetOut.lerp(pose.midpoint,MathUtils.smootherstep(p,.69,.727));
  const pan = entering ? blend*blend : leaving ? blend*(2-blend) : blend;
  targetOut.lerp(scratch, pan);
  if (entering) {
    // Pull out on an arc so turning toward the recording never pushes the lens back into the payload.
    const [fromX, fromY, fromZ] = from.offset;
    const [toX, toY, toZ] = to.offset;
    const angle = MathUtils.lerp(Math.atan2(fromX, fromZ), Math.atan2(toX, toZ), blend);
    const radius = MathUtils.lerp(Math.hypot(fromX, fromZ), Math.hypot(toX, toZ), blend);
    positionOut.set(Math.sin(angle) * radius, MathUtils.lerp(fromY, toY, blend), Math.cos(angle) * radius);
  } else {
    positionOut.set(MathUtils.lerp(from.offset[0], to.offset[0], blend), MathUtils.lerp(from.offset[1], to.offset[1], blend), MathUtils.lerp(from.offset[2], to.offset[2], blend));
  }
  positionOut.add(targetOut);
  const orbitWeight = ease((p - RECORDING_APPROACH_START) / (RECORDING_HOLD_START - RECORDING_APPROACH_START)) * (1 - ease((p - .95) / .035));
  const yaw = (ease(recordingPhase(p)) - .5) * .5 * orbitWeight;
  positionOut.sub(targetOut).applyAxisAngle(UP, yaw).add(targetOut);
  sampleOut.fov = MathUtils.lerp(from.fov, to.fov, blend);
  // Return to the right ahead of the tightest part of the payload approach.
  const reframe = fromIndex === 1 && toIndex === 2 ? blend + .75 * blend * (1 - blend) : blend;
  sampleOut.screenX = MathUtils.lerp(from.x, to.x, reframe);
  sampleOut.screenY = MathUtils.lerp(from.y, to.y, blend);
  sampleOut.altitudeKm = 8 + f * 22;
  sampleOut.shot = blend < .5 ? fromIndex : toIndex;
  return sampleOut;
}
