import type { ProcessedTrajectoryData, TrajectoryPoint } from "../../utils/csvDataUtils";
import { BufferAttribute, BufferGeometry, CylinderGeometry, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

/** Reuse one unit cylinder and write the final indexed buffers directly.
 * The unlit replay shader needs only position and relative archive time. */
export function buildTimeTubes(positions: Float32Array, pairs: [number, number][], data: ProcessedTrajectoryData, radius: number) {
  const geometry = new BufferGeometry();
  if (!pairs.length) return geometry;
  const cylinder = new CylinderGeometry(radius, radius, 1, 6, 1, true);
  const unit = cylinder.getAttribute("position"), indices = cylinder.index!;
  const count = unit.count * pairs.length;
  const vertices = new Float32Array(count * 3);
  const times = new Float32Array(count);
  const faces = new (count >= 65535 ? Uint32Array : Uint16Array)(indices.count * pairs.length);
  const start = new Vector3(), end = new Vector3(), direction = new Vector3(), point = new Vector3();
  const midpoint = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0);
  const rotation = new Quaternion(), transform = new Matrix4();
  const firstTime = data.points[0].timestamp;
  const duration = data.points[data.points.length - 1].timestamp - firstTime || 1;
  let cursor = 0, indexCursor = 0;
  for (let index = 0; index < pairs.length; index++) {
    const offset = index * 6;
    start.fromArray(positions, offset); end.fromArray(positions, offset + 3);
    direction.subVectors(end, start);
    const length = direction.length();
    if (length < 1e-8) continue;
    direction.multiplyScalar(1 / length);
    midpoint.addVectors(start, end).multiplyScalar(.5);
    rotation.setFromUnitVectors(up, direction);
    transform.compose(midpoint, rotation, scale.set(1, length, 1));
    const from = (data.points[pairs[index][0]].timestamp - firstTime) / duration;
    const to = (data.points[pairs[index][1]].timestamp - firstTime) / duration;
    for (let i = 0; i < indices.count; i++) faces[indexCursor++] = cursor + indices.getX(i);
    for (let i = 0; i < unit.count; i++) {
      point.fromBufferAttribute(unit, i).applyMatrix4(transform).toArray(vertices, cursor * 3);
      times[cursor++] = MathUtils.lerp(from, to, unit.getY(i) + .5);
    }
  }
  cylinder.dispose();
  if (cursor) {
    geometry.setIndex(new BufferAttribute(faces.subarray(0, indexCursor), 1));
    geometry.setAttribute("position", new BufferAttribute(vertices.subarray(0, cursor * 3), 3));
    geometry.setAttribute("pathTime", new BufferAttribute(times.subarray(0, cursor), 1));
  }
  return geometry;
}

export const RECORDING_ORIGIN = [0, 20, -25] as const;
export const RECORDING_CAMERA_TARGET = [0, 27.5, -25] as const;
export const RECORDING_KM_SCALE = .5;
export const RECORDING_GAP_MS = 60_000;

export interface RecordingGeometryData {
  /** One XYZ position per actual observation, preserving its native index. */
  positions: Float32Array;
  /** Six coordinates per connected pair. No pair spans a reception gap. */
  segmentPositions: Float32Array;
  groundPositions: Float32Array;
  pairs: [number, number][];
  /** Every chronologically adjacent pair, including explicitly estimated gaps. */
  completeSegmentPositions: Float32Array;
  completeGroundPositions: Float32Array;
  completePairs: [number, number][];
  /** Linear joins across reception gaps; never represented as measurements. */
  estimatedSegmentPositions: Float32Array;
  estimatedPairs: [number, number][];
  gapCount: number;
  pointCount: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

/**
 * A local ENU presentation of the partial recording. All three axes share the
 * same .5 scene units/km; altitude is absolute, not relative to the first fix.
 * The explanatory replay preserves every received fix. Complete joins between
 * them are estimates; positions outside the recorded interval are not inferred.
 */
export function projectRecordedObservation(point: Pick<TrajectoryPoint, "latitude" | "longitude" | "altitude">, center: ProcessedTrajectoryData["center"]): [number, number, number] {
  const eastKm = (point.longitude - center.lon) * Math.cos(center.lat * Math.PI / 180) * 111.32;
  const northKm = (point.latitude - center.lat) * 111.32;
  return [
    RECORDING_ORIGIN[0] + eastKm * RECORDING_KM_SCALE,
    RECORDING_ORIGIN[1] + point.altitude / 1000 * RECORDING_KM_SCALE,
    RECORDING_ORIGIN[2] - northKm * RECORDING_KM_SCALE,
  ];
}

export function buildRecordingGeometry(data: ProcessedTrajectoryData): RecordingGeometryData {
  const positions = new Float32Array(data.points.length * 3);
  const segments: number[] = [], ground: number[] = [];
  const complete: number[] = [], completeGround: number[] = [], estimated: number[] = [];
  const pairs: [number, number][] = [];
  const completePairs: [number, number][] = [], estimatedPairs: [number, number][] = [];
  const minimum: [number, number, number] = [Infinity, Infinity, Infinity];
  const maximum: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let gapCount = 0;
  for (let index = 0; index < data.points.length; index++) {
    const point = data.points[index];
    const coordinates = projectRecordedObservation(point, data.center);
    positions.set(coordinates, index * 3);
    for (let axis = 0; axis < 3; axis++) {
      minimum[axis] = Math.min(minimum[axis], coordinates[axis]);
      maximum[axis] = Math.max(maximum[axis], coordinates[axis]);
    }
    if (index === 0) continue;
    const delta = point.timestamp - data.points[index - 1].timestamp;
    const previous = index * 3 - 3;
    if (!Number.isFinite(delta) || delta <= 0) { gapCount++; continue; }
    complete.push(positions[previous], positions[previous + 1], positions[previous + 2], ...coordinates);
    completeGround.push(positions[previous], RECORDING_ORIGIN[1], positions[previous + 2], coordinates[0], RECORDING_ORIGIN[1], coordinates[2]);
    completePairs.push([index - 1, index]);
    if (delta > RECORDING_GAP_MS) {
      gapCount++;
      estimated.push(positions[previous], positions[previous + 1], positions[previous + 2], ...coordinates);
      estimatedPairs.push([index - 1, index]);
      continue;
    }
    segments.push(positions[previous], positions[previous + 1], positions[previous + 2], ...coordinates);
    ground.push(positions[previous], RECORDING_ORIGIN[1], positions[previous + 2], coordinates[0], RECORDING_ORIGIN[1], coordinates[2]);
    pairs.push([index - 1, index]);
  }
  if (!data.points.length) {
    for (let axis = 0; axis < 3; axis++) minimum[axis] = maximum[axis] = RECORDING_ORIGIN[axis];
  }
  return {
    positions, segmentPositions: new Float32Array(segments), groundPositions: new Float32Array(ground),
    completeSegmentPositions: new Float32Array(complete), completeGroundPositions: new Float32Array(completeGround),
    estimatedSegmentPositions: new Float32Array(estimated), completePairs, estimatedPairs,
    pairs, gapCount, pointCount: data.points.length, bounds: { min: minimum, max: maximum },
  };
}
