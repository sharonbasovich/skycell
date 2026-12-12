import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useTransform, type MotionValue } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { formatUTC, sampleTrajectory, type ProcessedTrajectoryData } from "@/utils/csvDataUtils";
import { recordingPhase } from "./scene/recordingReadout";
import { STORY_STOPS } from "./storyTiming";
import { useReplayTarget } from "./handoff";
import StaticRecording from "./StaticRecording";
import SignalTimeline from "./SignalTimeline";

const stops = ["Launch", "Altitude", "Payload", "Inside", "Signal", "Recording", "Results"];
const indexVisible = (p: number) => p > 0.073 && p < 0.973;
function closestStop(p: number) {
  return STORY_STOPS.reduce<number>(
    (best, stop, i) => (Math.abs(p - stop) < Math.abs(p - STORY_STOPS[best]) ? i : best),
    0,
  );
}

export function FlightIndex({
  progress,
  go,
  active,
}: {
  progress: MotionValue<number>;
  go: (index: number) => void;
  active: number;
}) {
  const opacity = useTransform(progress, [0, 0.048, 0.105, 0.95, 0.98], [0, 0, 1, 1, 0]);
  const [shown, setShown] = useState(() => indexVisible(progress.get()));
  const [nearest, setNearest] = useState(() => closestStop(progress.get()));
  const nav = useRef<HTMLElement>(null);
  useMotionValueEvent(progress, "change", (p) => {
    const visible = indexVisible(p);
    if (!visible && nav.current?.contains(document.activeElement))
      document.getElementById("main-content")?.focus({ preventScroll: true });
    setShown(visible);
    setNearest(closestStop(p));
  });
  const current = active < 0 ? nearest : active;
  const x = useTransform(
    progress,
    [...STORY_STOPS],
    stops.map((_, i) => i / (stops.length - 1)),
  );
  const left = useTransform(x, [0, 1], ["0%", "100%"]);
  return (
    <motion.nav
      ref={nav}
      aria-label="Flight chapters"
      aria-hidden={!shown}
      className="flight-index"
      style={{ opacity, pointerEvents: shown ? "auto" : "none" }}
    >
      <span className="index-rail">
        <motion.i style={{ scaleX: x }} />
        <motion.b style={{ left }} />
      </span>
      <span className="index-name" aria-hidden="true">
        {stops[current]}
      </span>
      {stops.map((name, i) => (
        <button
          key={name}
          type="button"
          onClick={() => go(i)}
          aria-label={name}
          tabIndex={shown ? 0 : -1}
          aria-current={current === i ? "step" : undefined}
        >
          <span>{name}</span>
        </button>
      ))}
    </motion.nav>
  );
}

export function ArchiveReadings({
  archive,
  progress,
  enabled,
  staticMode,
  returnPhase,
  onScrub,
}: {
  archive: ProcessedTrajectoryData;
  progress: MotionValue<number>;
  enabled: boolean;
  staticMode: boolean;
  returnPhase?: number;
  onScrub?: (phase: number) => void;
}) {
  const { points } = archive;
  const [phase, setPhase] = useState(() =>
    staticMode ? (returnPhase ?? recordingPhase(STORY_STOPS[5])) : recordingPhase(progress.get()),
  );
  useMotionValueEvent(progress, "change", (value) => {
    if (!staticMode) setPhase(recordingPhase(value));
  });
  const start = points[0].timestamp;
  const duration = points[points.length - 1].timestamp - start;
  const delta = Math.round(phase * duration);
  // The visual route may bridge gaps, but reported readings follow the
  // dashboard's hold-last-fix contract. The cursor remains at the chosen time.
  const { point: current, index, isGap } = sampleTrajectory(points, delta);
  const destination = `/dashboard?at=${delta}`;
  useReplayTarget(enabled ? destination : "");
  if (!current) return null;
  const previous = current.timestamp === points[index].timestamp ? index - 1 : index;
  const seek = (i: number) => setPhase((points[i].timestamp - start) / (duration || 1));
  return (
    <>
      {staticMode && <StaticRecording data={archive} selected={index} />}
      <div className="archive-panel">
        <div className="archive-stats">
          <span>
            <strong>{Math.round(current.altitude).toLocaleString("en-US")}</strong> m
          </span>
          <time dateTime={new Date(current.timestamp).toISOString()}>
            <strong>{formatUTC(current.timestamp)}</strong> UTC
          </time>
          {current.pressure != null && (
            <span className="packet-pressure">
              <strong>{current.pressure.toFixed(1)}</strong> hPa
            </span>
          )}
        </div>
        <SignalTimeline id="story-timeline" points={points} elapsed={delta} enabled={enabled}
          onSeek={time => {
            const next = time / (duration || 1);
            setPhase(next);
            if (!staticMode) onScrub?.(next);
          }} />
        <p>
          APEX-2-T tracker · {points.length} observations
          <br />
          <span className="estimated-key">
            {isGap
              ? `Signal gap · last fix ${formatUTC(points[index].timestamp)} UTC`
              : "Amber marks gaps over 60 seconds."}
          </span>
        </p>
        {staticMode && (
          <div className="story-record-steps">
            <button disabled={previous < 0} onClick={() => seek(previous)}>
              Previous fix
            </button>
            <button disabled={index === points.length - 1} onClick={() => seek(index + 1)}>
              Next fix
            </button>
          </div>
        )}
        <Link to={destination} className="flight-text-link" tabIndex={enabled ? 0 : -1}>
          Explore this moment <ArrowUpRight size={17} />
        </Link>
      </div>
    </>
  );
}
