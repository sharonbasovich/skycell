import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { flightAssets } from "../flightAssets";
import { followTime, sampleCinematicCamera } from "./cinematicCamera";
import { sampleFlightDynamics } from "./flightDynamics";
import { samplePayloadReveal } from "./PayloadReveal";
import { advanceOpening, canExposeFlight, composeOpening, createOpening, OPENING_SECONDS, openingHardware, titleCue } from "./opening";

describe("first exposure", () => {
  it("chooses one consistent map pair and the same lighting and vehicle on every screen", () => {
    const large = flightAssets(1920, 8192);
    expect(large.maps[2]).toMatch(/regional-earth\.webp$/);
    expect(large.detail).toMatch(/landsat-detail\.webp$/);
    for (const plan of [flightAssets(390, 8192), flightAssets(1549, 8192), flightAssets(2560, 4096)]) {
      expect(plan.maps[2]).toMatch(/regional-earth-2048\.webp$/);
      expect(plan.detail).toMatch(/landsat-detail-2048\.webp$/);
      expect(plan.lighting).toBe(large.lighting);
      expect(plan.rig).toEqual(large.rig);
    }
  });
  it("waits for complete imagery, lighting and the actual rig, including direct archive entry", () => {
    for (const p of [0, .335, .465, .605, .8, .95, 1]) {
      expect(canExposeFlight(p, false, true, true, true)).toBe(false);
      expect(canExposeFlight(p, true, false, true, true)).toBe(false);
      expect(canExposeFlight(p, true, true, false, true)).toBe(false);
      expect(canExposeFlight(p, true, true, true, true)).toBe(true);
      expect(canExposeFlight(p, true, true, true, false)).toBe(p !== .8 && p !== .95);
    }
  });
  it("preserves a paused shot, finishes on time even at 2 fps and honors skip", () => {
    expect(advanceOpening(.24, 0, false)).toBe(.24);
    expect(advanceOpening(.24, NaN, false)).toBe(.24);
    let slow = 0;
    for (let i = 0; i < 8; i++) slow = advanceOpening(slow, .5, false);
    expect(slow).toBe(1);
    let t = 0;
    for (let i = 0; i < 24; i++) t = advanceOpening(t, 1 / 60, true);
    expect(t).toBe(1);
    expect(advanceOpening(t, 1 / 60, false)).toBe(1);
  });
  it("seats every board before the cover shuts", () => {
    expect(samplePayloadReveal(openingHardware(0)).compute).toBe(1);
    expect(samplePayloadReveal(openingHardware(.62)).open).toBe(0);
    for (let i=0; i<=100; i++) {
      const state = samplePayloadReveal(openingHardware(i/100));
      if (state.open < .95) expect(state.sensor + state.compute + state.radio + state.power).toBe(0);
    }
  });
});

describe.each([[375,667],[390,844],[768,1024],[1440,900],[1528,639]])("live macro camera at %i × %i", (width,height) => {
  it("starts on the chip, keeps the moving payload in view, and lands exactly on the wind-led flight camera", () => {
    const scratch = createOpening(), position = new Vector3(), target = new Vector3();
    const camera = new PerspectiveCamera(30, width / height, .05, 160);
    let radius = 0;
    for (let i = 0; i <= 200; i++) {
      const t = i / 200, time = OPENING_SECONDS * t;
      const pose = sampleFlightDynamics(0,time);
      const portrait = width <= 700 || width/height < .95;
      const lens = sampleCinematicCamera(0, portrait, position, target, undefined,
        sampleFlightDynamics(0,followTime(0,time)));
      const landing = { position: position.clone(), target: target.clone(), lens: {...lens} };
      composeOpening(t, width / height, pose, position, target, lens, scratch);
      const next = position.distanceTo(target);
      expect(next).toBeGreaterThanOrEqual(radius - 1e-8);
      radius = next;
      camera.position.copy(position);
      camera.lookAt(target);
      camera.fov = lens.fov;
      camera.setViewOffset(width, height, (.5-lens.screenX)*width, (.5-lens.screenY)*height, width, height);
      camera.updateMatrixWorld();
      const point = (t < .3 ? scratch.chip : pose.payloadPosition).clone().project(camera);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z))).toBeLessThan(1);
      if (t >= titleCue(portrait)) {
        const crown = pose.balloonPosition.clone().add(new Vector3(0, .89, 0)).project(camera);
        expect((1 - crown.y) * .5).toBeGreaterThan(portrait ? .41 : .02);
      }
      if (t === 0) {
        expect(point.x).toBeCloseTo(0, 6);
        expect(point.y).toBeCloseTo(-.08, 6);
      }
      if (t >= .995) {
        expect(position.distanceTo(landing.position)).toBeLessThan(.001);
        expect(target.distanceTo(landing.target)).toBeLessThan(.001);
      }
      if (t === 1) expect({position,target,lens}).toEqual(landing);
    }
  });
});
