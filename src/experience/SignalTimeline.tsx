import { useMemo } from "react";
import { formatUTC, OBSERVATION_GAP_MS, type TrajectoryPoint } from "../utils/csvDataUtils";
import "./signal-timeline.css";

type Props = {
  id: string;
  points: TrajectoryPoint[];
  elapsed: number;
  onSeek: (time: number) => void;
  onPause?: () => void;
  enabled?: boolean;
};

/** Every band is sized in elapsed UTC time, including the silence between
 * packets. The native range retains keyboard and touch slider semantics. */
export default function SignalTimeline({ id, points, elapsed, onSeek, onPause, enabled = true }: Props) {
  const start = points[0].timestamp;
  const duration = points[points.length - 1].timestamp - start || 1;
  const marks = useMemo(() => {
    const gaps = [];
    let peak = points[0];
    for (let i = 1; i < points.length; i++) {
      const point = points[i], previous = points[i - 1];
      if (point.altitude > peak.altitude) peak = point;
      const span = point.timestamp - previous.timestamp;
      if (span > OBSERVATION_GAP_MS) gaps.push({ from: previous.timestamp - start, span });
    }
    return { gaps, peak: peak.timestamp - start };
  }, [start, points]);
  const percent = (time: number) => `${time / duration * 100}%`;
  const gap = marks.gaps.find(g => elapsed > g.from && elapsed < g.from + g.span);
  const note = gap ? `, signal gap, last fix ${formatUTC(start + gap.from)} UTC`
    : elapsed === marks.peak ? ", peak altitude" : "";
  return <div className="signal-timeline">
    <div className="signal-track" aria-hidden="true">
      <span className="signal-received" style={{ width: percent(elapsed) }} />
      {marks.gaps.map(({ from, span }) => <span key={from} className="signal-gap"
        style={{ left: percent(from), width: percent(span) }} />)}
      <span className="signal-peak" style={{ left: percent(marks.peak) }} />
    </div>
    <input id={id} type="range" min={0} max={duration} step={1} value={Math.round(elapsed)}
      tabIndex={enabled ? 0 : -1} aria-label="Flight timeline"
      aria-valuetext={`${formatUTC(start + elapsed)} UTC${note}`}
      onPointerDown={onPause} onChange={event => onSeek(Number(event.target.value))}
      onKeyDown={event => {
        const steps: Record<string, number> = {
          ArrowLeft: -1000, ArrowDown: -1000, ArrowRight: 1000, ArrowUp: 1000,
          PageDown: -60000, PageUp: 60000, Home: -duration, End: duration,
        };
        const step = steps[event.key];
        if (step === undefined) return;
        event.preventDefault();
        onPause?.();
        onSeek(Math.min(duration, Math.max(0, Math.round(elapsed + step))));
      }} />
  </div>;
}
