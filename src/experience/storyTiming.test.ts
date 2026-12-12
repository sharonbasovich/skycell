import { describe, expect, it } from "vitest";
import { returnLink } from "./handoff";
import { journeyProgress, journeyTravel, STORY_STOPS } from "./storyTiming";
import { recordingPhase } from "./scene/recordingReadout";

describe("flight viewport and replay time", () => {
  const duration = 4425000;
  it("keeps the peak at 18:47:21 UTC when phone controls retract, on a laptop and on rotation", () => {
    const peak = STORY_STOPS[5];
    for (const [stable, visible, dpr] of [
      [640, 640, 2],
      [640, 714, 2],
      [640, 695, 2],
      [768, 768, 1.25],
      [390, 390, 1],
      [884, 884, 3],
    ]) {
      const span = journeyTravel(9.5 * stable + visible, visible);
      const y = Math.round(peak * span * dpr) / dpr;
      const elapsed = Math.round(recordingPhase(journeyProgress(y, span, peak, dpr)) * duration);
      expect(elapsed).toBe(2175000);
      expect(journeyProgress(y + 2, span, peak, dpr)).toBeGreaterThan(peak);
      expect(journeyProgress(y - 2, span, peak, dpr)).toBeLessThan(peak);
    }
  });
  it("round trips the dashboard cursor without losing milliseconds", () => {
    for (const time of [0, 2175000, 2637500, 4424999, duration]) {
      const phase = Number(
        new URL(returnLink(time, duration), "https://skycell.vercel.app").searchParams.get("phase"),
      );
      expect(Math.round(phase * duration)).toBe(time);
    }
  });
});
