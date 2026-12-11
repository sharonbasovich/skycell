import { RECORDING_SCROLL_START, RECORDING_SCROLL_END } from "./scene/recordingReadout";

// The chapter navigation opens the archive at the peak tracker fix,
// 18:47:21 UTC in the 18:11:06 to 19:24:51 recording.
const peak = RECORDING_SCROLL_START + (RECORDING_SCROLL_END - RECORDING_SCROLL_START) * (2175 / 4425);

export const STORY_STOPS = [0, .165, .335, .465, .605, peak, 1] as const;
