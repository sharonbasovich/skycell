import { RECORDING_SCROLL_START, RECORDING_SCROLL_END } from "./scene/recordingReadout";

// The chapter navigation opens the archive at the peak tracker fix,
// 18:47:21 UTC in the 18:11:06 to 19:24:51 recording.
const peak = RECORDING_SCROLL_START + (RECORDING_SCROLL_END - RECORDING_SCROLL_START) * (2175 / 4425);

export const STORY_STOPS = [0, 0.165, 0.335, 0.465, 0.605, peak, 1] as const;

export function journeyTravel(journeyHeight: number, viewportHeight: number) {
  return Math.max(1, journeyHeight - viewportHeight);
}

export function journeyProgress(y: number, travel: number, archiveStop: number, dpr: number) {
  // Some engines quantize scroll offsets to whole CSS pixels, others to a
  // device pixel. Only restore the requested instant at its nearest stop.
  const tolerance = Math.max(0.5, 0.5 / (dpr || 1)) + 0.02;
  if (Math.abs(y - archiveStop * travel) <= tolerance) return archiveStop;
  return Math.min(1, Math.max(0, y / travel));
}
