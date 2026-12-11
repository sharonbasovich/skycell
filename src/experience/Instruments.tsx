import { useState, type CSSProperties } from "react";
import { motion, useMotionValueEvent, useTransform, type MotionValue } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { formatUTC, type ProcessedTrajectoryData } from "@/utils/csvDataUtils";
import { readRecordingAt, recordingPhase } from "./scene/recordingReadout";
import { STORY_STOPS } from "./storyTiming";
import StaticRecording from "./StaticRecording";

const stops = ["Launch","Altitude","Payload","Inside","Signal","Recording","Results"];
export function FlightIndex({ progress, go, active }: { progress: MotionValue<number>; go: (index: number) => void; active:number }) {
  const opacity = useTransform(progress,[0,.048,.105,.95,.98],[0,0,1,1,0]);
  const [shown,setShown] = useState(false);
  useMotionValueEvent(progress, "change", p => setShown(p > .073 && p < .973));
  const x = useTransform(progress, [...STORY_STOPS], stops.map((_,i)=>i/(stops.length-1)));
  return <motion.nav aria-label="Flight chapters" aria-hidden={!shown} className="flight-index" style={{opacity, pointerEvents:shown?"auto":"none"}}>
    <span className="index-rail"><motion.i style={{scaleX:x}} /></span>
    {stops.map((name,i) => <button key={name} type="button" onClick={()=>go(i)} aria-label={name} tabIndex={shown?0:-1} aria-current={active===i ? "step":undefined}>
      <span>{name}</span>
    </button>)}
  </motion.nav>;
}

export function ArchiveReadings({ archive, progress, enabled, staticMode }: { archive:ProcessedTrajectoryData; progress: MotionValue<number>; enabled:boolean; staticMode:boolean }) {
  const {points} = archive;
  const [phase,setPhase] = useState(()=>recordingPhase(progress.get()));
  const [observation,setObservation] = useState(0);
  useMotionValueEvent(progress,"change", value=>setPhase(recordingPhase(value)));
  const recorded = points[Math.min(observation,points.length-1)];
  const sample = readRecordingAt(archive,phase);
  const current = staticMode? recorded : sample;
  const sensor = staticMode? recorded:points[sample.segmentIndex];
  const delta = Math.round(current.timestamp-points[0].timestamp);
  return <>
    {staticMode && <StaticRecording data={archive} selected={observation} />}
    <div className="archive-panel">
      <div className="archive-stats" style={{"--phase": phase} as CSSProperties}>
        <span><strong>{(current.altitude/1000).toFixed(2)}</strong> km</span>
        <time dateTime={new Date(current.timestamp).toISOString()}><strong>{formatUTC(current.timestamp)}</strong> UTC</time>
        {sensor.pressure!=null&&<span className="packet-pressure"><strong>{sensor.pressure.toFixed(1)}</strong> hPa</span>}
      </div>
      <p>APEX-2-T tracker · {points.length} observations<br/><span className="estimated-key">Amber marks gaps over 60 seconds.</span></p>
      {staticMode&&<div className="story-record-steps">
        <button disabled={observation===0} onClick={()=>setObservation(i=>i-1)}>Previous fix</button>
        <button disabled={observation===points.length-1} onClick={()=>setObservation(i=>i+1)}>Next fix</button>
      </div>}
      <Link to={`/dashboard?at=${delta}`} className="flight-text-link" tabIndex={enabled?0:-1}>Explore this moment <ArrowUpRight size={17} /></Link>
    </div>
  </>;
}
