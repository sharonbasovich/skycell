import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Clock3,
  Database,
  Pause,
  Play,
  ArrowLeft,
  RotateCcw,
  Route,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import TelemetryGraphs from "@/components/dashboard/TelemetryGraphs";
import { returnLink, useReplayTarget } from "@/experience/handoff";
import { useFlightReplay } from "@/hooks/use-flight-replay";
import {
  formatDuration,
  formatUTC,
  groundDistance,
  parseCSVData,
  type ProcessedTrajectoryData,
  type TrajectoryPoint,
} from "@/utils/csvDataUtils";

const TrajectoryVisualization = lazy(
  () => import("@/components/dashboard/TrajectoryVisualization"),
);
const EMPTY_POINTS: TrajectoryPoint[] = [];
const number = (value: number | null, decimals = 1) =>
  value === null ? "—" : value.toFixed(decimals);
const coordinate = (value: number, positive: string, negative: string) =>
  `${Math.abs(value).toFixed(4)}° ${value >= 0 ? positive : negative}`;

export default function Dashboard() {
  const [data, setData] = useState<ProcessedTrajectoryData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const points = data?.points ?? EMPTY_POINTS;
  const replay = useFlightReplay(points);
  const [search] = useSearchParams();
  const startMs = Number(search.get("at"));
  const { duration, seek } = replay;
  const story = returnLink(replay.elapsed, duration);
  useReplayTarget(story);
  useEffect(() => {
    if (duration > 0 && Number.isFinite(startMs)) seek(startMs);
  }, [duration, seek, startMs]);
  const peakMs = useMemo(() => points.length
    ? points.reduce((best, point) => best.altitude >= point.altitude ? best : point).timestamp - points[0].timestamp
    : 0, [points]);
  const distance = useMemo(() => groundDistance(points), [points]);
  const largestGap = useMemo(
    () =>
      points.reduce(
        (largest, point, index) =>
          index
            ? Math.max(largest, point.timestamp - points[index - 1].timestamp)
            : largest,
        0,
      ),
    [points],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    parseCSVData(controller.signal)
      .then((archive) => {
        if (!archive.points.length)
          throw new Error(
            "The flight archive contains no valid position observations.",
          );
        setData(archive);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : "The flight archive could not be loaded.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  const current = replay.point;
  const recorded = points[replay.index];
  const gap =
    recorded && points[replay.index + 1]
      ? (points[replay.index + 1].timestamp - recorded.timestamp) / 1000
      : 0;
  const buttonClass =
    "inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2.5 text-sm transition-colors hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40";

  return (
    <div className="replay-page">
      <div className="flight-lab">
        <div className="replay-head">
          <div>
            <h1>Flight replay</h1>
            <p>June 21, 2025 · APEX-2-T tracker via SondeHub</p>
          </div>
          <Link to={story} className="flight-text-link">
            <ArrowLeft size={17} /> Return to the flight
          </Link>
        </div>

        {loading && (
          <div
            className="flex h-64 items-center justify-center rounded-2xl border border-border bg-card/40 text-muted-foreground"
            role="status"
          >
            <Activity className="mr-3 h-5 w-5 animate-pulse" /> Loading the
            flight archive…
          </div>
        )}
        {!loading && error && (
          <div
            className="rounded-2xl border border-red-400/30 bg-red-400/5 p-8"
            role="alert"
          >
            <h2 className="font-semibold">Archive unavailable</h2>
            <p className="mt-2 text-sm text-muted-foreground">{error}</p>
            <button
              className={`${buttonClass} mt-5`}
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && data && current && (
          <>
            <div className="flight-metrics">
              {[
                {
                  title: "Peak altitude",
                  value: `${(data.bounds.alt.max / 1000).toFixed(3)} km`,
                  icon: <ArrowUpRight size={16} />,
                },
                {
                  title: "Recording length",
                  value: formatDuration(replay.duration),
                  icon: <Clock3 size={16} />,
                },
                {
                  title: "Ground track",
                  value: `${(distance / 1000).toFixed(1)} km`,
                  icon: <Route size={16} />,
                },
                {
                  title: "Observations",
                  value: points.length.toLocaleString(),
                  icon: <Database size={16} />,
                },
              ].map((metric) => (
                <div
                  key={metric.title}
                  className="flight-metric"
                >
                  <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{metric.title}</span>
                    <span className="text-sky-400">{metric.icon}</span>
                  </div>
                  <p className="text-xl font-semibold tabular-nums sm:text-2xl">
                    {metric.value}
                  </p>
                </div>
              ))}
            </div>

            <section
              className="time-console"
              aria-label="Flight replay controls"
            >
              <div className="time-buttons">
                <button
                  onClick={replay.toggle}
                  disabled={!replay.duration}
                  className={`${buttonClass} min-w-[115px] border-sky-400/40 bg-sky-400/15 text-primary hover:bg-sky-400/25`}
                  aria-label={replay.isPlaying ? "Pause replay" : "Play replay"}
                >
                  {replay.isPlaying ? <Pause size={16} /> : <Play size={16} />}
                  {replay.isPlaying
                    ? "Pause"
                    : replay.elapsed >= replay.duration
                      ? "Replay"
                      : "Play flight"}
                </button>
                <button
                  onClick={replay.reset}
                  className={buttonClass}
                  aria-label="Reset replay"
                >
                  <RotateCcw size={16} />
                  <span className="hidden sm:inline">Reset</span>
                </button>
                <label
                  className="flex items-center gap-2 text-xs text-muted-foreground"
                  htmlFor="replay-speed"
                >
                  <span className="sr-only">Speed</span>
                  <select
                    id="replay-speed"
                    value={replay.speed}
                    onChange={(event) =>
                      replay.setSpeed(Number(event.target.value))
                    }
                    className="rounded-lg border border-border bg-[#111b2c] px-2 py-2.5 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {[1, 25, 100, 250].map((speed) => (
                      <option key={speed} value={speed}>
                        {speed}×
                      </option>
                    ))}
                  </select>
                </label>
                <button className={buttonClass} onClick={() => { if(replay.isPlaying) replay.toggle(); seek(peakMs); }}>Jump to peak</button>
                <div className="time-display">
                  <p className="text-sm font-medium tabular-nums">
                    {formatUTC(current.timestamp)}{" "}
                    <span className="text-xs text-muted-foreground">UTC</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {replay.isPlaying
                      ? "Replaying archive"
                      : replay.elapsed >= replay.duration
                        ? "Replay complete"
                        : "Replay paused"}
                  </p>
                </div>
              </div>
              <label htmlFor="flight-timeline" className="sr-only">
                Flight timeline
              </label>
              <input
                id="flight-timeline"
                type="range"
                min={0}
                max={replay.duration || 1}
                step={1000}
                value={replay.elapsed}
                onChange={(event) => {
                  replay.seek(Number(event.target.value));
                }}
                onPointerDown={() => {
                  if (replay.isPlaying) replay.toggle();
                }}
                className="time-scrub"
                style={{ backgroundSize: `${replay.elapsed / (replay.duration || 1) * 100}% 2px` }}
                aria-valuetext={`${formatUTC(current.timestamp)} UTC`}
              />
              <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground">
                <span>{formatUTC(points[0].timestamp)} UTC</span>
                <span>
                  {Math.round((replay.elapsed / (replay.duration || 1)) * 100)}%
                </span>
                <span>
                  {formatUTC(points[points.length - 1].timestamp)} UTC
                </span>
              </div>
              {replay.isGap && (
                <p className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-500">
                  Reception gap · no new tracker observations for this{" "}
                  {formatDuration(gap * 1000)} segment. Position is held at the
                  last received sample.
                </p>
              )}
            </section>

            <div className="replay-plots">
              <TelemetryGraphs
                points={points}
                timestamp={current.timestamp}
                onSeek={replay.seek}
              />
              <div className="min-w-0 space-y-4">
                <Suspense
                  fallback={
                    <div className="flex h-[420px] items-center justify-center rounded-2xl border border-border text-sm text-muted-foreground">
                      Loading trajectory viewer…
                    </div>
                  }
                >
                  <TrajectoryVisualization
                    data={data}
                    point={current}
                    index={replay.index}
                  />
                </Suspense>
                <div className="grid grid-cols-3 gap-3 rounded-xl border border-border/70 bg-card/40 p-4 text-center">
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      Latitude
                    </p>
                    <p className="mt-1 text-xs font-medium tabular-nums sm:text-sm">
                      {coordinate(current.latitude, "N", "S")}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      Longitude
                    </p>
                    <p className="mt-1 text-xs font-medium tabular-nums sm:text-sm">
                      {coordinate(current.longitude, "E", "W")}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      Altitude
                    </p>
                    <p className="mt-1 text-xs font-medium tabular-nums sm:text-sm">
                      {Math.round(current.altitude).toLocaleString()} m
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <section
              className="mt-5 rounded-2xl border border-border/70 bg-card/40 p-5"
              aria-label="Recorded tracker readings"
            >
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  Tracker readings
                </h2>
                <p className="text-xs text-muted-foreground">
                  {formatUTC(recorded.timestamp)} UTC · sensor values held until
                  the next observation
                </p>
              </div>
              <div className="grid grid-cols-2 gap-6 sm:grid-cols-5">
                {[
                  {
                    title: "Ground speed",
                    value: number(recorded.speed, 0),
                    unit: "km/h",
                  },
                  {
                    title: "Tracker temperature",
                    value: number(recorded.temperature, 0),
                    unit: "°C",
                  },
                  {
                    title: "Tracker battery",
                    value: number(recorded.battery, 2),
                    unit: "V",
                  },
                  {
                    title: "Pressure",
                    value: number(recorded.pressure ?? null, 1),
                    unit: "hPa",
                  },
                  {
                    title: "Signal to noise",
                    value: number(recorded.snr ?? null, 1),
                    unit: "dB",
                  },
                ].map((metric) => (
                  <div key={metric.title}>
                    <p className="text-xs text-muted-foreground">
                      {metric.title}
                    </p>
                    <p className="mt-2 text-xl font-medium tabular-nums">
                      {metric.value}{" "}
                      <span className="text-xs text-muted-foreground">
                        {metric.unit}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <details className="mt-6 rounded-xl border border-border/60 px-5 py-4 text-sm">
              <summary className="cursor-pointer font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                About this data and replay
              </summary>
              <div className="mt-4 space-y-3 text-sm leading-6 text-muted-foreground">
                <p>
                  Source: archived APEX tracker / SondeHub data. Payload
                  callsign:{" "}
                  <span className="text-foreground">
                    {data.source.callsigns.join(", ") || "not provided"}
                  </span>
                  . The archive contains {data.source.rows} rows. Times are displayed in UTC.
                </p>
                <p>
                  This partial archive begins and ends in flight. The longest reception gap is{" "}
                  {formatDuration(largestGap)}. Gaps over 60 seconds break the
                  plotted path and hold the last position during replay.
                  Ground-track distance sums geodesic distances between
                  successive recorded positions, including straight distances
                  across gaps.
                </p>
                <p>
                  The event tracker used Horus Binary v2 near 432.625 MHz.
                  SkyCell sent its own packets over a separate 915 MHz Meshtastic link.
                </p>
                <div className="flex flex-wrap gap-4">
                  <a
                    href={`${import.meta.env.BASE_URL}data.csv`}
                    download
                    className="inline-flex items-center gap-1.5 text-sky-400 hover:underline"
                  >
                    <ArrowDownToLine size={14} /> Download CSV
                  </a>
                  <a
                    href="https://sondehub.org/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sky-400 hover:underline"
                  >
                    SondeHub <ArrowUpRight size={14} />
                  </a>
                  <Link
                    to="/development"
                    className="text-sky-400 hover:underline"
                  >
                    Project development →
                  </Link>
                </div>
              </div>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
