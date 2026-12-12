import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { motionValue } from "framer-motion";
import { describe, expect, it } from "vitest";
import { formatUTC, parseCSVText } from "../utils/csvDataUtils";
import { ArchiveReadings, FlightIndex } from "./Instruments";
import { instrumentKeys, nearestInstrument, separatePins } from "./hardware";
import { RECORDING_SCROLL_END, RECORDING_SCROLL_START } from "./scene/recordingReadout";

const archive = parseCSVText(readFileSync(new URL("../../public/data.csv", import.meta.url), "utf8"));
const elapsed = 2637500;
const readings = (staticMode: boolean, time = elapsed) => {
  const phase = time / 4425000;
  const cursor = motionValue(
    RECORDING_SCROLL_START + (RECORDING_SCROLL_END - RECORDING_SCROLL_START) * phase,
  );

  const props = { archive, progress: cursor, enabled: true, staticMode, returnPhase: phase };
  return renderToStaticMarkup(
    <StaticRouter location="/">
      <ArchiveReadings {...props} />
    </StaticRouter>,
  );
};

describe("sky flight controls", () => {
  it("maps the full 650 seconds of silent intervals and the peak by UTC", () => {
    const html = readings(false);
    expect(html).toContain('value="2637500"');
    expect(html).toContain('max="4425000"');
    expect(html).toContain(`class="signal-peak" style="left:${2175000/4425000*100}%`);
    const bands = Array.from(html.matchAll(/class="signal-gap" style="left:([\d.]+)%;width:([\d.]+)%/g));
    expect(bands).toHaveLength(8);
    expect(bands.reduce((sum,band) => sum + Number(band[2])*4425/100,0)).toBeCloseTo(650,5);
  });
  it("picks the nearest projected board and leaves empty space available for orbit", () => {
    const points = [{instrument:"radio" as const,x:17,y:12},{instrument:"power" as const,x:34,y:25}];
    expect(nearestInstrument(points,32,17,24)).toBe("power");
    expect(nearestInstrument(points,14,17,24)).toBe("radio");
    expect(nearestInstrument(points,120,103,24)).toBeNull();
  });
  it("separates overlapping sensor and power pins without moving their anchors", () => {
    const points = instrumentKeys.map((instrument,i) => ({
      instrument, anchorX: [118,190,64,190][i], anchorY: [120,136,100,127][i], x: 0, y: 0,
    }));
    separatePins(points);
    const positions = structuredClone(points);
    for (const pin of points) {
      for (const other of points) if (pin !== other)
        expect(Math.hypot(pin.x-other.x,pin.y-other.y)).toBeGreaterThan(43);
      expect(nearestInstrument(points,pin.anchorX,pin.anchorY,24)).toBe(pin.instrument);
    }
    separatePins(points);
    expect(points).toEqual(positions);
  });
  it("holds the last received values while the diagram bridges a reception gap", () => {
    const html = readings(false);
    expect(html).toContain("19,255");
    expect(html).toContain("66.9");
    expect(html).toContain("Signal gap · last fix 18:54:01");
    expect(html).toContain("/dashboard?at=2637500");
  });
  it("preserves a selected instant in the static archive as well", () => {
    const html = readings(true);
    expect(html).toContain("/dashboard?at=2637500");
    expect(html).toContain("19,255");
    expect(html).toContain("18:55:03");
  });
  it("holds all eight telemetry gaps, resuming exactly at each subsequent fix", () => {
    const { points } = archive;
    let gaps = 0;
    for (const [i, fix] of points.entries()) {
      const next = points[i + 1];
      if (!next || next.timestamp - fix.timestamp <= 60000) continue;
      gaps++;
      const t = (fix.timestamp + next.timestamp) / 2 - points[0].timestamp;
      for (const mode of [true, false]) {
        const html = readings(mode, t);
        expect(html).toContain("Signal gap · last fix " + formatUTC(fix.timestamp));
        expect(html).toContain(Math.round(fix.altitude).toLocaleString("en-US"));
        if (fix.pressure != null) expect(html).toContain(fix.pressure.toFixed(1));
        expect(html).toContain("/dashboard?at=" + t);
        const resumed = readings(mode, next.timestamp - points[0].timestamp);
        expect(resumed).not.toContain("Signal gap");
        expect(resumed).toContain(Math.round(next.altitude).toLocaleString("en-US"));
      }
    }
    expect(gaps).toBe(8);
  });
  it.each([0, 1])("keeps all seven hidden chapter links out of tab order at %s", (p) => {
    const html = renderToStaticMarkup(<FlightIndex progress={motionValue(p)} active={-1} go={() => {}} />);
    expect(html.match(/tabindex="-1"/gi)).toHaveLength(7);
  });
  it.each([0.24, 0.76])("names a current chapter while framing is in transit at %s", (p) => {
    const html = renderToStaticMarkup(<FlightIndex progress={motionValue(p)} active={-1} go={() => {}} />);
    expect(html).toContain('aria-current="step"');
    expect(html).not.toContain('aria-hidden="true" class="flight-index"');
  });
});
