import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { parseCSVText } from "../../utils/csvDataUtils";
import { STORY_STOPS } from "../storyTiming";
import { createPayloadRevealAnchors, samplePayloadReveal, samplePayloadRevealAnchors } from "./PayloadReveal";
import { createFlightDynamicsPose, sampleFlightDynamics, type FlightDynamicsPose } from "./flightDynamics";
import { ANTENNA_TIP, fitInspection, followTime, pinOpacity, recordingFollow, recordingOpacity, recordingWeight, sampleCinematicCamera, storyFlightProgress, type CinematicCameraSample } from "./cinematicCamera";
import { buildRecordingGeometry } from "./recordingGeometry";
import { createRecordingPlaybackSample, recordingPhase, sampleRecordingPlayback } from "./recordingPlayback";

const VIEWPORTS = [[360, 780], [390, 844], [415, 582], [768, 1024], [1440, 900], [1272, 716]] as const;
const WIND_TIMES = [0, 1.7, 4.3, 8, 14, 23, 37];
const TRANSITIONS = [[.055, .125], [.205, .300], [.365, .425], [.505, .570], [.69, .815], [.95, .985]] as const;

function actor(progress: number, time = 8, scrollOffset?: Vector3) {
  return sampleFlightDynamics(storyFlightProgress(progress), time, createFlightDynamicsPose(), scrollOffset);
}
function portraitCamera(width: number, height: number) {
  return width <= 700 || width / height < .95;
}
function snapshot(progress: number, narrow: boolean, time = 8, pose = actor(progress, time)) {
  const position = new Vector3(), target = new Vector3();
  return { position, target, pose, ...sampleCinematicCamera(progress, narrow, position, target, undefined, pose) };
}
function projectedCamera(progress: number, width: number, height: number, time: number, lag = 0) {
  const cameraTime = followTime(progress,time);
  const narrow = portraitCamera(width, height);
  const initial = snapshot(progress, narrow, time, actor(progress, cameraTime));
  const scrollOffset = lag ? initial.target.clone().sub(initial.position).cross(new Vector3(0, 1, 0)).setY(0).normalize().multiplyScalar(lag) : undefined;
  const pose = actor(progress, time, scrollOffset);
  const sample = scrollOffset ? snapshot(progress, narrow, time, actor(progress, cameraTime, scrollOffset)) : initial;
  const camera = new PerspectiveCamera(sample.fov, width / height, .05, 160);
  camera.position.copy(sample.position); camera.lookAt(sample.target);
  camera.setViewOffset(width, height, -(sample.screenX - .5) * width, -(sample.screenY - .5) * height, width, height);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  return { camera, pose };
}
function boxPoints(min: [number, number, number], max: [number, number, number]): Vector3[] {
  const points: Vector3[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) points.push(new Vector3(x, y, z));
  return points;
}
function payloadWorld(points: Vector3[], pose: FlightDynamicsPose) {
  return points.map(point => point.applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition));
}
function closedPayload(pose: FlightDynamicsPose, antenna = false) {
  const points = boxPoints([-.28, -.10, -.115], [.28, .185, .115]);
  if (antenna) points.push(...boxPoints([-.745, -.04, -.04], [-.28, .04, .04]));
  return payloadWorld(points, pose);
}
function fullTrain(pose: FlightDynamicsPose) {
  const points = closedPayload(pose, true);
  // A 0.94 m radius encloses the authored inflated/deformed envelope. Test its
  // silhouette, not merely whether the look-at point happens to be visible.
  for (let latitude = 0; latitude <= 12; latitude++) {
    const phi = Math.PI * latitude / 12;
    for (let longitude = 0; longitude < 24; longitude++) {
      const theta = 2 * Math.PI * longitude / 24;
      points.push(new Vector3(.94 * Math.sin(phi) * Math.cos(theta), .94 * Math.cos(phi), .94 * Math.sin(phi) * Math.sin(theta)).add(pose.balloonPosition));
    }
  }
  points.push(pose.neck.clone(), pose.loop.clone());
  return points;
}
function inspectionAssembly(progress: number, pose: FlightDynamicsPose) {
  const state = samplePayloadReveal(progress), anchors = samplePayloadRevealAnchors(progress, createPayloadRevealAnchors());
  const points = boxPoints([-.28, -.10, -.115], [.28, .07, .115]);
  const capRotation = new Quaternion().setFromEuler(new Euler(-.11 * state.open, 0, .025 * state.open));
  for (const point of boxPoints([-.278, .068, -.112], [.278, .097, .112])) {
    points.push(point.applyQuaternion(capRotation).add(new Vector3(0, .22 * state.open, -.11 * state.open)));
  }
  points.push(anchors.suspension.clone());
  for (const [role, width, depth, top] of [["compute", .164, .102, .026], ["radio", .065, .086, .015], ["power", .082, .061, .037], ["sensor", .045, .035, .013]] as const) {
    for (const point of boxPoints([-width / 2, -.003, -depth / 2], [width / 2, top, depth / 2])) points.push(point.add(anchors[role]));
  }
  return payloadWorld(points, pose);
}
function frameBounds(points: Vector3[], camera: PerspectiveCamera, width: number, height: number) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, near = Infinity, far = -Infinity;
  const projected = new Vector3();
  for (const point of points) {
    projected.copy(point).project(camera);
    const x = (projected.x + 1) * width / 2, y = (1 - projected.y) * height / 2;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    near = Math.min(near, projected.z); far = Math.max(far, projected.z);
  }
  return { left, right, top, bottom, near, far };
}

describe("camera and annotation handoffs", () => {
  it("keeps the flight delay, suspension driver and inspection pins continuous", () => {
    for (const p of [.205,.25,.29,.411,.434,.496,.512,.78,.785,.799,.80,.825,.95,.96,.97]) {
      for (const sample of [recordingFollow,pinOpacity,(x: number) => followTime(x,10)])
        expect(Math.abs(sample(p-1e-7) - sample(p+1e-7))).toBeLessThan(.00003);
    }
    expect(followTime(0,.11)).toBe(0);
    expect(followTime(.335,10)).toBe(10);
    expect(followTime(.90,10)).toBeCloseTo(9.68);
    expect(recordingFollow(.80)).toBe(1);
    expect(recordingFollow(.97)).toBe(0);
    expect(pinOpacity(STORY_STOPS[3])).toBe(1);
    expect(pinOpacity(.411)).toBe(0);
    expect(pinOpacity(.512)).toBe(0);
  });
  it("keeps the same airborne payload in view as camera lag fades at .25", () => {
    for (const time of WIND_TIMES) {
      const points = [.25-1e-7,.25+1e-7].map(p => {
        const {pose,camera} = projectedCamera(p,390,844,time);
        return pose.payloadPosition.project(camera).multiply(new Vector3(195,422,1));
      });
      expect(points[0].distanceTo(points[1])).toBeLessThan(.05);
    }
  });
});

describe.each([false, true])("flight-to-payload camera (narrow=%s)", narrow => {
  it("keeps the full journey finite and clamps exceptional input to an endpoint", () => {
    const invalid = [];
    for (let i = 0; i <= 800; i++) {
      const sample = snapshot(i / 800, narrow, 13);
      if (![...sample.position.toArray(), ...sample.target.toArray(), sample.fov, sample.altitudeKm, sample.screenX, sample.screenY].every(Number.isFinite)
        || sample.position.distanceTo(sample.target) <= .6 || sample.fov <= 20 || sample.fov >= 55
        || sample.screenX <= .05 || sample.screenX >= .95 || sample.screenY <= .05 || sample.screenY >= .95
        || !(Number.isInteger(sample.shot) && sample.shot >= 0 && sample.shot < STORY_STOPS.length)) invalid.push({ progress: i / 800, sample });
    }
    expect(invalid).toEqual([]);
    for (const [exceptional, expected] of [[NaN, 0], [-Infinity, 0], [Infinity, 1], [-12, 0], [12, 1]]) {
      const sample = snapshot(exceptional, narrow), endpoint = snapshot(expected, narrow);
      expect(sample.position.toArray()).toEqual(endpoint.position.toArray()); expect(sample.target.toArray()).toEqual(endpoint.target.toArray());
      expect([sample.fov, sample.altitudeKm, sample.shot]).toEqual([endpoint.fov, endpoint.altitudeKm, endpoint.shot]);
    }
  });

  it("ascends 8–30 km and holds altitude through the hardware inspection", () => {
    let previous = 8, largestDrop = 0, minimum = Infinity, maximum = -Infinity;
    for (let i = 0; i <= 1000; i++) {
      const altitude = snapshot(i / 1000, narrow).altitudeKm;
      largestDrop = Math.max(largestDrop, previous - altitude);
      minimum = Math.min(minimum, altitude); maximum = Math.max(maximum, altitude);
      previous = altitude;
    }
    expect(largestDrop).toBeLessThanOrEqual(1e-10); expect(minimum).toBe(8); expect(maximum).toBe(30);
    expect(snapshot(0, narrow).altitudeKm).toBe(8); expect(snapshot(1, narrow).altitudeKm).toBe(30);
    const heldAltitude = snapshot(.27, narrow).altitudeKm;
    for (const progress of [.30, .335, .40, .465, .53]) expect(snapshot(progress, narrow).altitudeKm).toBe(heldAltitude);
  });

  it("follows the moving payload including its independent rotation", () => {
    for (const progress of [.335, .465, .605, .68]) {
      const before = snapshot(progress, narrow, 1), after = snapshot(progress, narrow, 11);
      expect(before.pose.payloadPosition.distanceTo(after.pose.payloadPosition)).toBeGreaterThan(.1);
      expect(before.target.distanceTo(after.target)).toBeGreaterThan(.1); expect(before.position.distanceTo(after.position)).toBeGreaterThan(.1);
      const localBefore = before.target.clone().sub(before.pose.payloadPosition).applyQuaternion(before.pose.payloadQuaternion.clone().invert());
      const localAfter = after.target.clone().sub(after.pose.payloadPosition).applyQuaternion(after.pose.payloadQuaternion.clone().invert());
      expect(localBefore.distanceTo(localAfter)).toBeLessThan(1e-12);
      expect(before.position.distanceTo(before.target)).toBeCloseTo(after.position.distanceTo(after.target), 10);
    }
    for (const progress of [0, .165, 1]) {
      const sample = snapshot(progress, narrow, 9);
      expect(sample.target.distanceTo(sample.pose.midpoint)).toBeLessThan(1e-12);
    }
  });

  it("enters the payload, opens directly from code to the recording, then returns to flight", () => {
    const distances = STORY_STOPS.map(progress => { const sample = snapshot(progress, narrow); return sample.position.distanceTo(sample.target); });
    expect(distances[2]).toBeLessThan(distances[0] * .20); expect(distances[3]).toBeLessThan(3);
    expect(distances[4]).toBeGreaterThan(distances[2] * 2); expect(distances[4]).toBeLessThan(distances[0] * .60);
    expect(distances[5]).toBeGreaterThan(distances[0] * 1.8); expect(distances[6]).toBeLessThan(distances[5] * .70);
    expect(distances[6]).toBeGreaterThan(distances[2] * 5);
    STORY_STOPS.forEach((progress, index) => expect(snapshot(progress, narrow).shot).toBe(index));

    let previousDistance = distances[4];
    for (let i = 0; i <= 100; i++) {
      const sample = snapshot(.69 + (.815 - .69) * (i / 100), narrow);
      const distance = sample.position.distanceTo(sample.target);
      expect(distance).toBeGreaterThanOrEqual(previousDistance - 1e-8);
      previousDistance = distance;
    }
  });

  it("joins reading holds with zero camera endpoint velocity and acceleration", () => {
    // Keep the actor fixed to isolate choreography from actual wind motion.
    const pose = actor(.465, 8);
    for (const [start, end] of TRANSITIONS) for (const [boundary, direction] of [[start, 1], [end, -1]]) {
      const center = snapshot(boundary, narrow, 8, pose);
      const before = snapshot(boundary - 1e-6, narrow, 8, pose), after = snapshot(boundary + 1e-6, narrow, 8, pose);
      expect(before.position.distanceTo(after.position)).toBeLessThan(1e-7); expect(before.target.distanceTo(after.target)).toBeLessThan(1e-7);
      for (const field of ["fov", "screenX", "screenY"] as const) expect(Math.abs(before[field] - after[field])).toBeLessThan(1e-8);
      const fine = center.position.distanceTo(snapshot(boundary + direction * .00005, narrow, 8, pose).position);
      const coarse = center.position.distanceTo(snapshot(boundary + direction * .00010, narrow, 8, pose).position);
      expect(fine / coarse).toBeCloseTo(.125, 2);
    }
  });

  it("reverses identical poses and reuses caller storage", () => {
    const forward = Array.from({ length: 161 }, (_, index) => snapshot(index / 160, narrow, 17));
    for (let i = forward.length - 1; i >= 0; i--) {
      snapshot((i * .379) % 1, !narrow, 3);
      const reverse = snapshot(i / 160, narrow, 17);
      expect(reverse.position.toArray()).toEqual(forward[i].position.toArray()); expect(reverse.target.toArray()).toEqual(forward[i].target.toArray());
      for (const field of ["fov", "altitudeKm", "screenX", "screenY", "shot"] as const) expect(reverse[field]).toBe(forward[i][field]);
    }
    const position = new Vector3(), target = new Vector3(), scratch = new Vector3();
    const state: CinematicCameraSample = { fov: 0, altitudeKm: 0, shot: -1, screenX: 0, screenY: 0 };
    expect(sampleCinematicCamera(.465, narrow, position, target, state, actor(.465), scratch)).toBe(state);
    expect([position, target, scratch].every(vector => vector.toArray().every(Number.isFinite))).toBe(true);
  });

  it("orbits the recording by scroll while keeping its scale, target and reversible framing", () => {
    const pose = actor(.87, 8);
    const samples = [.815, .84, .87, .91, .95].map(progress => snapshot(progress, narrow, 8, pose));
    const distance = Math.hypot(62, 24, 10);
    for (const sample of samples) {
      expect(sample.target.toArray()).toEqual([0, 27.5, -25]);
      expect(sample.position.distanceTo(sample.target)).toBeCloseTo(distance, 10);
      expect(sample.fov).toBe(narrow ? 47 : 35);
    }
    const start = samples[0].position.clone().sub(samples[0].target), end = samples[4].position.clone().sub(samples[4].target);
    expect(Math.atan2(end.x, end.z) - Math.atan2(start.x, start.z)).toBeCloseTo(.5, 10);
    expect(samples[0].position.distanceTo(samples[4].position)).toBeGreaterThan(30);
    for (let index = samples.length - 1; index >= 0; index--) {
      const reverse = snapshot([.815, .84, .87, .91, .95][index], narrow, 8, pose);
      expect(reverse.position.toArray()).toEqual(samples[index].position.toArray());
    }
  });
});

describe.each(VIEWPORTS)("subject framing at %ix%i", (width, height) => {
  // Camera composition follows aspect ratio; the page header remains governed
  // by its CSS width breakpoint, so a portrait tablet still reserves 75 px.
  const header = width <= 700 ? 67 : 75;
  function frameFailures(progress: number, points: (pose: FlightDynamicsPose) => Vector3[], lag = 0) {
    const failures = [];
    for (const time of WIND_TIMES) {
      const { camera, pose } = projectedCamera(progress, width, height, time, lag), bounds = frameBounds(points(pose), camera, width, height);
      if (!(bounds.left > 8 && bounds.right < width - 8 && bounds.top > header + 8 && bounds.bottom < height - 8 && bounds.near > -1 && bounds.far < 1)) {
        failures.push({ progress, time, bounds, required: { left: 8, right: width - 8, top: header + 8, bottom: height - 8, near: -1, far: 1 } });
      }
    }
    return failures;
  }
  it("shows the entire wind-led train and antenna at flight reading stops", () => {
    expect([0, .165, 1].flatMap(progress => frameFailures(progress, fullTrain))).toEqual([]);
  });
  it("keeps the train visible across the leftward pass and brings the payload to the right", () => {
    const pass = [0, .055, .07, .09, .11, .125, .165, .205].flatMap(progress =>
      [-1.4, 0, 1.4].flatMap(lag => frameFailures(progress, fullTrain, lag)));
    const approach = [.23, .25, .27, .29, .30, .335].flatMap(progress =>
      [-1.4, 0, 1.4].flatMap(lag => frameFailures(progress, closedPayload, lag)));
    expect([...pass, ...approach]).toEqual([]);

    for (const time of WIND_TIMES) {
      const start = projectedCamera(0, width, height, time);
      const left = projectedCamera(.165, width, height, time);
      const detail = projectedCamera(.335, width, height, time);
      const screenX = (point: Vector3, camera: PerspectiveCamera) => (point.clone().project(camera).x + 1) / 2;
      expect(screenX(start.pose.balloonPosition, start.camera)).toBeGreaterThan(.58);
      expect(screenX(left.pose.balloonPosition, left.camera)).toBeLessThan(.36);
      expect(screenX(detail.pose.payloadPosition, detail.camera)).toBeGreaterThan(.56);
    }
  });
  it("frames the full enclosure, cutaway and code chapter hardware", () => {
    const closed = frameFailures(.335, pose => closedPayload(pose));
    const opened = frameFailures(.465, pose => inspectionAssembly(.465, pose));
    const code = frameFailures(.605, pose => inspectionAssembly(.605, pose));
    expect([...closed, ...opened, ...code]).toEqual([]);
  });
});

describe("photographic and illustrated hardware", () => {
  it.each([[320,800],[390,844],[360,620],[1366,768]])("keeps the housing and antenna tip clear throughout wind and parallax at %ix%i", (width, height) => {
    const p = .335, portrait = portraitCamera(width,height);
    const camera = new PerspectiveCamera(1, width/height, .05, 160);
    const upright = new Vector3(0,1,0);
    for (let time = 0; time < 90; time += .63) {
      const pose = actor(p,time);
      const points = closedPayload(pose);
      points.push(new Vector3(...ANTENNA_TIP).applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition));
      for (const pointer of [-1,0,1]) {
        const sample = snapshot(p,portrait,time,pose);
        const offset = sample.position.sub(sample.target).applyAxisAngle(upright,pointer*.179);
        offset.y += pointer*.082;
        sample.screenX -= pointer*.009;
        sample.screenY -= pointer*.007;
        camera.position.copy(sample.target).add(offset);
        camera.lookAt(sample.target);
        camera.updateMatrixWorld();
        fitInspection(camera.matrixWorldInverse,sample,pose,width,height,1,offset,0,true);
        camera.fov = sample.fov;
        camera.setViewOffset(width,height,-width*(sample.screenX-.5),-height*(sample.screenY-.5),width,height);
        camera.updateProjectionMatrix();
        const bounds = frameBounds(points,camera,width,height);
        const ok = bounds.left >= (portrait?13:width*.445) && bounds.right <= width-13 &&
          bounds.top >= (portrait?height*.33:70) && bounds.bottom <= height-(portrait?125:60);
        if (!ok) throw new Error(JSON.stringify({width,height,time,pointer,bounds}));
      }
    }
  });
});

describe("rotating the cutaway on short and tall screens", () => {
  it.each([[360,640], [393,851], [844,390], [1366,768]])("leaves room for the shell and drag hint at %ix%i", (width, height) => {
    const p = .465;
    const portrait = portraitCamera(width, height);
    const anchors = samplePayloadRevealAnchors(p, createPayloadRevealAnchors());
    const camera = new PerspectiveCamera(1, width / height, .05, 160);
    const axis = new Vector3(0, 1, 0);
    for (const time of WIND_TIMES) {
      const pose = actor(p,time);
      const hardware = inspectionAssembly(p, pose);
      for (const selection of [null, "radio", "compute", "sensor", "power"] as const) {
        for (const yaw of [-65, -38, 0, 38, 65]) {
          const sample = snapshot(p, portrait, time, pose);
          const { target, position } = sample;
          const offset = position.clone().sub(target);
          if (selection) {
            target.lerp(anchors[selection].clone().applyQuaternion(pose.payloadQuaternion).add(pose.payloadPosition), .67);
            offset.multiplyScalar(portrait ? .81 : .75).applyAxisAngle(axis, -.34);
          }
          offset.applyAxisAngle(axis, -yaw * Math.PI / 180);
          position.copy(offset).add(target);
          camera.position.copy(position);
          camera.lookAt(target);
          camera.updateMatrixWorld();
          fitInspection(camera.matrixWorldInverse, sample, pose, width, height, 1, offset);
          camera.fov = sample.fov;
          camera.setViewOffset(width, height, -width*(sample.screenX-.5), -height*(sample.screenY-.5), width, height);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();
          const bounds = frameBounds(hardware,camera,width,height);
          const label = JSON.stringify({ selection, yaw, time, bounds });
          expect(bounds.left,label).toBeGreaterThan(portrait ? 9 : width*.416);
          expect(bounds.right,label).toBeLessThan(width-9);
          expect(bounds.top,label).toBeGreaterThan(portrait ? height*.33 : 51);
          expect(bounds.bottom,label).toBeLessThan(height-(portrait ? 103 : 48));
          expect(bounds.right-bounds.left,label).toBeGreaterThan(Math.min(width,height)*.255);
        }
      }
    }
  });
});

describe("scroll recording frames its complete path and the moving vehicle", () => {
  const archive = parseCSVText(readFileSync(new URL("../../../public/data.csv", import.meta.url), "utf8"));
  const recording = buildRecordingGeometry(archive);
  it.each([[390,844],[360,620],[320,800],[1366,768]])("tracks the airborne rig through both recording transitions at %ix%i", (width,height) => {
    const camera = new PerspectiveCamera(1,width/height,.05,160);
    const phases = [.725,.745,.765,.78,.79,.80,.81,...Array.from({length:36},(_,i)=>.95+i*.001)];
    const failed = [];
    for (const p of phases) for (const time of WIND_TIMES) {
      const pose = actor(p,time);
      const cameraPose = actor(p,followTime(p,time));
      const fix = sampleRecordingPlayback(archive,recordingPhase(p),createRecordingPlaybackSample()).position;
      const offset = fix.clone().sub(pose.balloonPosition).multiplyScalar(recordingWeight(p));
      for (const current of [pose,cameraPose]) {
        current.balloonPosition.add(offset);
        current.payloadPosition.add(offset);
        current.midpoint.add(offset);
        current.loop.add(offset);
        current.neck.add(offset);
      }
      const sample = snapshot(p,portraitCamera(width,height),time,cameraPose);
      camera.position.copy(sample.position);
      camera.lookAt(sample.target);
      camera.fov = sample.fov;
      camera.setViewOffset(width,height,-width*(sample.screenX-.5),-height*(sample.screenY-.5),width,height);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const bounds = frameBounds(fullTrain(pose),camera,width,height);
      if (bounds.left < 2 || bounds.right > width-2 || bounds.top < 2 || bounds.bottom > height-2)
        failed.push({p,time,bounds});
      if (recordingOpacity(p)>.40) expect(pose.balloonPosition.distanceTo(fix)).toBeLessThan(1e-6);
    }
    if (failed.length) throw new Error(JSON.stringify({ failures: failed.length, first: failed[0],last: failed.at(-1) }));
  });
  const paddedPoints: Vector3[] = [];
  // Linear estimates stay in the convex hull of their actual endpoints. Every
  // fix, complete ground join and ±0.2 path/stem envelope is included.
  for (const positions of [recording.positions, recording.completeGroundPositions]) {
    for (let index = 0; index < positions.length; index += 3) {
      for (const x of [-.2, .2]) for (const y of [-.2, .2]) for (const z of [-.2, .2]) {
        paddedPoints.push(new Vector3(positions[index] + x, positions[index + 1] + y, positions[index + 2] + z));
      }
    }
  }
  it.each(VIEWPORTS)("keeps the full path and traveling balloon clear at %ix%i", (width, height) => {
    expect(recording.pointCount).toBe(332);
    const mobileCSS = width <= 700, narrow = portraitCamera(width, height), header = mobileCSS ? 67 : 75;
    const headingTop = mobileCSS ? height < 650 ? 87 : 99 : height < 740 ? 100 : height * .14;
    const headingFont = mobileCSS ? height < 650 ? 31 : 35 : width <= 1050 ? width * .056 : height < 740 ? width * .043 : Math.min(72, Math.max(42, width * .048));
    const readingFont = mobileCSS ? 29 : Math.min(52, Math.max(30, width * .035));
    const readoutBottom = mobileCSS ? height < 650 ? 69 : 73 : height * .075;
    const required = {
      left: narrow ? 16 : width * .49,
      right: width - 16,
      // Portrait composition reserves two real heading lines. Desktop uses
      // the adjacent right field, so only the header needs vertical clearance.
      top: narrow ? headingTop + headingFont * (mobileCSS ? 1.08 : 1.045) * 2 + 16 : header + 28,
      // Current UI has a reading + source line, without the removed slider.
      bottom: height - readoutBottom - readingFont * 1.1 - 22 - 32 - 12,
    };
    const failures = [];
    const playback = createRecordingPlaybackSample();
    for (const progress of [.815, .84, .87, .91, .95]) {
      const sample = snapshot(progress, narrow);
      const camera = new PerspectiveCamera(sample.fov, width / height, .05, 160);
      camera.position.copy(sample.position); camera.lookAt(sample.target);
      camera.setViewOffset(width, height, -(sample.screenX - .5) * width, -(sample.screenY - .5) * height, width, height);
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      sampleRecordingPlayback(archive, recordingPhase(progress), playback);
      const trainPoints = [];
      // The authored balloon is at the sampled coordinate; the enclosure hangs
      // roughly4m below. Include the full independently moving silhouette at
      // seven wind phases plus a conservative ±.9m body-lag envelope.
      for (const time of WIND_TIMES) {
        const pose = actor(progress, time), translation = playback.position.clone().sub(pose.balloonPosition);
        trainPoints.push(...fullTrain(pose).map(point => point.add(translation)));
      }
      trainPoints.push(...boxPoints([-1.65, -4.25, -1.1], [1.18, -3.5, 1.1]).map(point => point.add(playback.position)));
      for (const [subject, points] of [["path", paddedPoints], ["vehicle", trainPoints]] as const) {
        const bounds = frameBounds(points, camera, width, height);
        if (!(bounds.left >= required.left && bounds.right <= required.right && bounds.top >= required.top && bounds.bottom <= required.bottom && bounds.near > -1 && bounds.far < 1)) failures.push({ progress, subject, bounds, required });
      }
    }
    expect(failures).toEqual([]);
  });
});
