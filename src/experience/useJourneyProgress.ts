import { useLayoutEffect, useRef, type RefObject } from "react";
import { useMotionValue, useSpring } from "framer-motion";
import { journeyTravel, journeyProgress } from "./storyTiming";

/** The sticky stage includes the live browser-bar inset. Its extra height is
 * shared by the journey so hiding a phone's chrome doesn't change the route. */
export function useJourneyProgress(
  journey: RefObject<HTMLElement>,
  viewport: RefObject<HTMLDivElement>,
  stop: number,
  disabled: boolean,
  waiting: boolean,
) {
  const direct = useRef(waiting);
  useLayoutEffect(() => { direct.current = waiting; }, [waiting]);
  const target = useMotionValue(0);
  const scrub = useRef<(value: number) => void>(() => {});
  const progress = useSpring(target, {
    stiffness: 185,
    damping: 26,
    mass: 0.8,
    restDelta: 0.000003,
    restSpeed: 0.000003,
  });
  useLayoutEffect(() => {
    const run = journey.current,
      stage = viewport.current;
    if (disabled || !run || !stage) return;
    let travel = 0,
      origin = 0;
    // A physical CSS pixel spans several seconds in the recording. Retain
    // the precise scrubbed UTC instant until the page moves off that pixel.
    let precise: number | null = null;
    const read = () => {
      const value = journeyProgress(window.scrollY - origin, travel, precise ?? stop, window.devicePixelRatio);
      if (value !== precise) precise = null;
      target.set(value);
      // A restored scroll or instant route jump can arrive after the first
      // measurement. Start on its exact frame instead of springing from zero.
      if (direct.current) progress.jump(value);
    };
    scrub.current = value => {
      precise = value;
      window.scrollTo({ top: origin + value * travel, behavior: "instant" });
      target.set(value);
      progress.jump(value);
    };
    const measure = () => {
      const rect = run.getBoundingClientRect();
      const span = journeyTravel(rect.height, stage.getBoundingClientRect().height);
      const top = rect.top + window.scrollY;
      if (Math.abs(span - travel) < 0.1 && Math.abs(top - origin) < 0.1) return;
      const previous = travel > 0 ? target.get() : null;
      travel = span;
      origin = top;
      run.style.setProperty("--measured-travel", travel + "px");
      if (previous !== null) window.scrollTo({ top: origin + previous * travel, behavior: "instant" });
      read();
      progress.jump(target.get());
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(run);
    observer.observe(stage);
    window.addEventListener("scroll", read, { passive: true });
    return () => {
      window.removeEventListener("scroll", read);
      observer.disconnect();
      run.style.removeProperty("--measured-travel");
    };
  }, [disabled, journey, viewport, target, progress, stop]);
  return { progress, scrub };
}
