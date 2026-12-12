import { createContext, useContext, useEffect } from "react";
import type { MotionValue } from "framer-motion";

// The header lives outside the lazy route. Keep it in sync without rerendering
// the flight and 3D scene for every tick of the dashboard's playback clock.
export const ReplayTarget = createContext<MotionValue<string> | null>(null);

export function useReplayTarget(path: string) {
  const target = useContext(ReplayTarget);
  useEffect(() => {
    target?.set(path);
  }, [path, target]);
  useEffect(() => () => target?.set(""), [target]);
}

export function returnLink(elapsed: number, duration: number) {
  return duration
    ? `/?phase=${(Math.round(elapsed) / duration).toFixed(10)}#flight-archive`
    : "/#flight-archive";
}
