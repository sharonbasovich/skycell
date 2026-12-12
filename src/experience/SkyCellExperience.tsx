import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { ArrowUpRight, ArrowDown } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { parseCSVData, type ProcessedTrajectoryData } from "@/utils/csvDataUtils";
import { useJourneyProgress } from "./useJourneyProgress";
import { STORY_STOPS } from "./storyTiming";
import FlightPoster from "./FlightPoster";
import { prepareFlight } from "./flightAssets";
import type { FlightStage } from "./scene/cinematicTypes";
import InspectionOrbit from "./InspectionOrbit";
import { ArchiveReadings, FlightIndex } from "./Instruments";
import { instruments, instrumentKeys, type Instrument, workbench } from "./hardware";
import StoryHeading, { type HeadingTreatment } from "./StoryHeading";
import StoryPhotoCard, { type StoryPhoto } from "./StoryPhotoCard";
import { recordingPhase, RECORDING_SCROLL_START, RECORDING_SCROLL_END } from "./scene/recordingReadout";
import "./experience.css";

// Don't replay a launch on every trip to the engineering log or dashboard.
let enteredFlight = false;
const AscentScene = lazy(() => import("./AscentScene"));
const IDS = ["ascent", "climb", "hardware", "inside", "connection", "flight-archive", "story-end"];
const RANGES = [[0, .045, .085], [.117, .13, .19, .215], [.282, .304, .356, .375], [.408, .434, .496, .515], [.553, .578, .67, .71], [.795, .815, .95, .965], [.972, .988, 1]];
const ENDING_INDEX = IDS.length - 1;
const HEADING_POINTER_SPRING = { stiffness: 170, damping: 27 };
const PHOTOS: Record<"enclosure" | "electronics" | "launch", StoryPhoto> = {
  enclosure: {
    src: "/gallery/1000004204.jpg", preview: "/gallery/hardware-enclosure-1600.webp", width: 1600, height: 1200,
    alt: "The taped foam enclosure with its black side antenna and blue suspension fitting.", caption: "The flight enclosure and antenna.",
  },
  electronics: {
    src: "/gallery/1000004195.jpg", preview: "/gallery/hardware-electronics-1600.webp", width: 1200, height: 1600,
    alt: "Flight electronics, radio hardware, converter and power connections assembled on the workbench.", caption: "The electronics before packaging.",
  },
  launch: {
    src: "/gallery/PXL_20250621_172905846.MP.jpg", preview: "/gallery/hardware-launch.webp", width: 659, height: 880,
    alt: "Two SkyCell launch balloons and their payload rising over Massachusetts.", caption: "SkyCell’s balloon launch.",
  },
};
class SceneBoundary extends Component<{ children: ReactNode; onFailure: (error?: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { this.props.onFailure(error); }
  render() { return this.state.failed ? null : this.props.children; }
}
function Chapter({ index, progress, active, children }: { index: number; progress: MotionValue<number>; active: boolean; children: ReactNode }) {
  const range = RANGES[index];
  const opacity = useTransform(progress, range, index === 0 ? [1, 1, 0] : index === ENDING_INDEX ? [0, 1, 1] : [0, 1, 1, 0]);
  const y = useTransform(progress, range, index === 0 ? [0, 0, -18] : index === ENDING_INDEX ? [18, 0, 0] : [18, 0, 0, -18]);
  return <motion.section className={`story-chapter story-chapter-${index}`} style={{ opacity, y, pointerEvents: active ? "auto" : "none" }} aria-hidden={!active} aria-labelledby={`story-heading-${index}`}>{children}</motion.section>;
}

export default function SkyCellExperience() {
  const [search] = useSearchParams();
  const headingChoice = Number(search.get("headings"));
  const showHeadingExperiments = headingChoice === 1 || headingChoice === 2 || headingChoice === 3;
  const headingTreatment: HeadingTreatment = showHeadingExperiments ? headingChoice : 2;
  const journey = useRef<HTMLElement>(null), viewport = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const orbitTarget = useMotionValue(0);
  const orbit = useSpring(orbitTarget, {stiffness:175, damping:24, mass:.95});
  const pointerX = useMotionValue(0), pointerY = useMotionValue(0);
  const headingPointerX = useSpring(pointerX, HEADING_POINTER_SPRING);
  const headingPointerY = useSpring(pointerY, HEADING_POINTER_SPRING);
  const presented = useMotionValue(0), shade = useTransform(presented, [0, .25, .30, .78, .82, .95, .98, 1], [.58,.28,.86,.88,.94,.94,.67,.67]);
  const reduced = Boolean(useReducedMotion());
  const [assets] = useState(prepareFlight);
  const [opening] = useState(() => !enteredFlight && !window.location.hash && !search.has("phase"));
  const [stage, setStage] = useState<FlightStage>("waiting");
  const [skipOpening, setSkipOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const ready = stage !== "waiting";
  const [visible, setVisible] = useState(document.visibilityState === "visible"), [onscreen, setOnscreen] = useState(true);
  const [active, setActive] = useState(0), [archive, setArchive] = useState<ProcessedTrajectoryData | null>(null), [archiveError, setArchiveError] = useState(false), [attempt, setAttempt] = useState(0);
  const [inspection, setInspection] = useState<Instrument | null>(null);
  const pin = useRef<HTMLDivElement>(null);
  const projections = useRef(instrumentKeys.map(instrument => ({
    instrument, x: Infinity, y: Infinity, anchorX: 0, anchorY: 0,
  })));
  const inspect = (key: Instrument) => setInspection(current => current === key ? null : key);
  const returnPhase = Number(search.get("phase"));
  const recordingStop = search.has("phase") && Number.isFinite(returnPhase)
    ? RECORDING_SCROLL_START + (RECORDING_SCROLL_END - RECORDING_SCROLL_START) * Math.min(1,Math.max(0,returnPhase))
    : STORY_STOPS[5];
  const [photo, setPhoto] = useState<StoryPhoto | null>(null);
  const photoTrigger = useRef<HTMLButtonElement | null>(null);
  const staticMode = reduced || !assets || failed, showScene = !staticMode;
  const { progress, scrub } = useJourneyProgress(journey, viewport, recordingStop, staticMode, !ready);
  const onStage = useCallback((value: FlightStage) => {
    enteredFlight = true;
    setStage(value);
  }, []);
  const onFailure = useCallback(() => { setFailed(true); setStage("waiting"); }, []);
  useEffect(() => {
    if (staticMode || stage === "live") return;
    const skip = (event: KeyboardEvent) => { if (event.key === "Escape") setSkipOpening(true); };
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  }, [stage, staticMode]);
  useEffect(() => {
    if (staticMode || ready || !visible) return;
    // A hung network request must not strand the page behind the curtain.
    const timer = window.setTimeout(onFailure, 35000);
    return () => window.clearTimeout(timer);
  }, [onFailure, staticMode, ready, visible]);
  useMotionValueEvent(presented, "change", value => {
    let nearest = -1;
    RANGES.forEach((range, i) => { if ((i === 0 || value > range[0] + .003) && (i === ENDING_INDEX || value < range[range.length - 1] - .003)) nearest = i; });
    const current = document.activeElement?.closest(".story-chapter");
    if (current && !current.classList.contains("story-chapter-"+nearest))
      document.getElementById("main-content")?.focus({preventScroll:true});
    setActive(nearest);
    if (nearest !== 3) {
      setInspection(null);
      orbitTarget.set(0);
    }
    if (viewport.current) viewport.current.dataset.chapter = String(nearest);
  });
  useMotionValueEvent(progress, "change", value => {
    if (!ready && !staticMode) presented.set(value);
  });
  useEffect(() => {
    const visibility = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", visibility);
    const observer = new IntersectionObserver(([entry]) => setOnscreen(entry.isIntersecting && entry.intersectionRect.height > 100), { threshold: [0, .01, .025, .05, .1], rootMargin: "-74px 0px 0px" });
    if (journey.current) observer.observe(journey.current);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  useEffect(() => {
    const controller = new AbortController(); setArchiveError(false);
    parseCSVData(controller.signal).then(data => { if (!data.points.length) throw new Error("No recorded positions"); if (!controller.signal.aborted) setArchive(data); }).catch(() => { if (!controller.signal.aborted) setArchiveError(true); });
    return () => controller.abort();
  }, [attempt]);
  useLayoutEffect(() => {
    // A WebGL fallback replaces the tall animation path with normal sections.
    // A deep link may already have scrolled to the now-removed animated anchor.
    if (!staticMode) return;
    const id = window.location.hash.slice(1);
    if (IDS.includes(id) && id !== "ascent") document.getElementById(id)?.scrollIntoView({behavior:"instant"});
  }, [staticMode]);
  const go = (index: number) => {
    const anchor = document.getElementById(index === 0 ? "ascent" : IDS[index]);
    if (anchor) window.scrollTo({ top: anchor.getBoundingClientRect().top + scrollY, behavior: staticMode ? "instant" : "smooth" });
  };
  const tab = (index: number) => staticMode || active === index ? 0 : -1;
  const photoCard = (image: StoryPhoto, index: number) => <StoryPhotoCard photo={image} tabIndex={tab(index)}
    crop={image === PHOTOS.electronics ? (inspection ? workbench[inspection] : [.5,.49,1]) : undefined}
    marked={image === PHOTOS.electronics && (inspection === "compute" || inspection === "power")}
    onOpen={trigger => { photoTrigger.current = trigger; setPhoto(image); }} />;
  const restoreFocus = (event: Event, target: HTMLButtonElement | null) => {
    event.preventDefault();
    if (target?.isConnected && !target.closest('[aria-hidden="true"]')) target.focus();
    else document.querySelector<HTMLAnchorElement>('.sky-header nav a')?.focus();
  };
  const heading = (index: number, lines: string[]) => <StoryHeading index={index} lines={lines} range={RANGES[index]} progress={presented} treatment={headingTreatment} pointerX={headingPointerX} pointerY={headingPointerY} staticMode={staticMode} />;
  const content = (index: number) => {
    switch (index) {
      case 0: return <>
        <h1 className="wordmark" id="story-heading-0" aria-label="SkyCell">Sky<span>Cell</span></h1>
        <p className="story-lead">We sent a radio network into the stratosphere to keep people connected when cell towers fail.</p>
        {!staticMode && <button type="button" className="story-scroll-cue" tabIndex={tab(0)} onClick={() => go(1)}>
          <span className="arrow-disc"><ArrowDown size={19} strokeWidth={1.5} aria-hidden="true" /></span>Follow the flight
        </button>}
        <div className="prize"><svg width="37" height="65" viewBox="0 0 37 65" fill="currentColor" aria-hidden="true">
          <g id="laurel"><path d="M30 62Q-3 42 19 8" fill="none" stroke="currentColor" strokeWidth="1.2"/>
          {Array.from({length:7},(_,i) => <g key={i} transform={["translate(16 16) rotate(31)","translate(12 23) rotate(13)","translate(10.5 30)","translate(10.6 37) rotate(-11)","translate(13.2 44) rotate(-24)","translate(17.5 50) rotate(-38)","translate(23 56) rotate(-51)"][i]}>
            <path d="M0,1Q-7,-1 -6,-11Q0,-8 0,1M0,1Q.5,-6 7,-8Q6,-2 0,1"/>
          </g>)}</g>
        </svg><span><b>1st Place</b>APEX 2025</span><svg width="37" height="65" viewBox="0 0 37 65" fill="currentColor" aria-hidden="true">
        <use href="#laurel" /></svg></div>
      </>;
      case 1: return <>
        {heading(1, ["98,110 ft"])}
        <p>Our balloon climbed nearly 30 kilometres above Massachusetts. We wanted to see how far a radio signal could travel from up there.</p>
      </>;
      case 2: return <>
        {heading(2, ["A relay", "in the sky."])}
        <p>We insulated the flight computer and radio with foam and mounted an antenna on the side of the enclosure.</p>
        {photoCard(PHOTOS.enclosure, index)}
      </>;
      case 3: return <>
        {heading(3, ["Inside SkyCell"])}
        {active===3 && !staticMode && ready && <InspectionOrbit angle={orbitTarget} pins={pin} projections={projections} onPick={inspect} />}
        <div className="module-controls" role="group" aria-label="Inspect a payload component">
          {instrumentKeys.map(key => <button type="button"
            key={key} aria-pressed={inspection===key} tabIndex={tab(index)} onClick={()=>inspect(key)}>
            {instruments[key].name}
          </button>)}
        </div>
        <p className="component-caption" key={inspection??"default"} aria-live="polite">
          {inspection ? instruments[inspection].text : staticMode ? "Choose a component to explore the electronics we tested on the workbench." : "Tap a point on the illustrated cutaway to explore the hardware we tested on the workbench."}
        </p>
        {photoCard(PHOTOS.electronics, index)}
      </>;
      case 4: return <>
        {heading(4, ["70 km"])}
        <p>Our ground station picked up the 915 MHz signal from 70 kilometres away. Only a few packets made it through.</p>
        <Link to="/development#lessons" className="flight-text-link" tabIndex={tab(index)}>What we learned <ArrowUpRight size={17}/></Link>
      </>;
      case 5: return <>
        {heading(5, ["The flight path"])}
        {archive ? <ArchiveReadings key={recordingStop} returnPhase={recordingPhase(recordingStop)} archive={archive} progress={presented} enabled={tab(index)===0} staticMode={staticMode}
          onScrub={fraction => scrub.current(RECORDING_SCROLL_START + (RECORDING_SCROLL_END - RECORDING_SCROLL_START) * fraction)} />
          : archiveError ? <button type="button" className="flight-text-link" tabIndex={tab(index)} onClick={()=>setAttempt(n=>n+1)}>Load the recording again</button>
          : <p role="status">Loading the flight recording…</p>}
      </>;
      default: return <>
        {heading(ENDING_INDEX, ["First at APEX."])}
        <p>Four students, two balloons and one radio prototype. We took first place at Hack Club’s international research hackathon in June 2025.</p>
        {photoCard(PHOTOS.launch, index)}
        <div className="end-choices">
          <Link to="/development" className="flight-text-link" tabIndex={tab(index)}>Build log <ArrowUpRight size={17}/></Link>
          <a className="flight-text-link" href="https://github.com/knivier/SkyCell" target="_blank" rel="noreferrer" tabIndex={tab(index)}>Flight software <ArrowUpRight size={17}/></a>
        </div>
      </>;
    }
  };
  return <div id="top" className={`sky-experience sky-story ${staticMode ? "sky-story-static" : "is-" + stage}`}>
    <section ref={journey} className="story-journey" id="ascent" aria-label="The SkyCell flight">
      {!staticMode && IDS.slice(1).map((id, i) => <div key={id} id={id} className="story-anchor" style={{ top: `calc(var(--measured-travel, var(--flight-travel)) * ${id==="flight-archive"?recordingStop:STORY_STOPS[i + 1]})` }} aria-hidden="true" />)}
      <div ref={viewport} className="story-viewport" onPointerMove={event => { if (event.pointerType === "mouse") { const rect = event.currentTarget.getBoundingClientRect(); pointer.current.x = (event.clientX - rect.left) / rect.width * 2 - 1; pointer.current.y = (event.clientY - rect.top) / rect.height * 2 - 1; pointerX.set(pointer.current.x); pointerY.set(pointer.current.y); } }} onPointerLeave={() => { pointer.current.x = pointer.current.y = 0; pointerX.set(0); pointerY.set(0); }}>
        <div className={`story-visual${ready && showScene ? " is-ready" : ""}`} aria-busy={showScene && !ready}>
          {staticMode && <FlightPoster />}
          <div ref={pin} hidden={active !== 3 || !ready || !showScene || !visible || !onscreen || Boolean(photo)} className="instrument-pins" aria-hidden="true">
            {instrumentKeys.map(key => <i key={key} className={inspection === key ? "instrument-marker selected" : "instrument-marker"}><b /></i>)}
          </div>
          {assets && showScene && <div className="story-canvas"><SceneBoundary onFailure={onFailure}><Suspense fallback={null}><AscentScene assets={assets} opening={opening} skipOpening={skipOpening} archiveError={archiveError} orbit={orbit} progress={progress} presentedProgress={presented} active={onscreen && visible && photo === null} archive={archive} pointer={pointer} inspection={inspection} pin={pin} projections={projections} onStage={onStage} onFailure={onFailure} /></Suspense></SceneBoundary></div>}
        </div>
        <motion.div className="story-shade" style={{ opacity: shade }} aria-hidden="true" />
        {stage === "opening" && !staticMode && <button className="story-skip-intro" type="button" onClick={() => setSkipOpening(true)}>Skip intro <ArrowUpRight size={16} aria-hidden="true" /></button>}
        {showHeadingExperiments && !staticMode && <nav className="story-heading-experiments" aria-label="Heading experiments"><span>Type experiments</span>{([1, 2, 3] as const).map(choice => <Link key={choice} to={`?headings=${choice}#${IDS[Math.max(0, active)]}`} aria-current={headingTreatment === choice ? "page" : undefined}>{choice}<span className="sr-only">: {choice === 1 ? "Lift" : choice === 2 ? "Depth" : "Signal"}</span></Link>)}</nav>}
        {!staticMode && <div className="story-copy">{IDS.map((id, index) => <Chapter key={id} index={index} progress={presented} active={active === index}>{content(index)}</Chapter>)}</div>}
        {!staticMode && <>
          <FlightIndex progress={presented} active={active} go={go} />
        </>}
        {failed && !reduced && <button className="story-retry" type="button" onClick={() => location.reload()}>Reload the 3D journey</button>}
      </div>
      {staticMode && <div className="story-static-copy">{IDS.map((id, index) => <section id={index === 0 ? undefined : id} className={`story-static-chapter story-static-chapter-${index}`} key={id}>{content(index)}</section>)}</div>}
    </section>
    <Dialog open={photo !== null} onOpenChange={open => { if (!open) setPhoto(null); }}>
      <DialogContent className="story-photo-dialog" onCloseAutoFocus={event => restoreFocus(event, photoTrigger.current)}>
        <DialogTitle>{photo?.caption ?? "Project photograph"}</DialogTitle>
        <DialogDescription className="sr-only">Original photograph from the SkyCell project archive.</DialogDescription>
        {photo && <img src={photo.src} alt={photo.alt} />}
        {photo === PHOTOS.electronics && <p>We photographed the electronics on the workbench. The cutaway illustrates how the parts worked together. Board positions and the roles of the smaller boards are approximate.</p>}
      </DialogContent>
    </Dialog>
  </div>;
}
