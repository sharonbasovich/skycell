import { useRef, useState, type PointerEvent, type RefObject } from "react";
import { MoveHorizontal } from "lucide-react";
import type { MotionValue } from "framer-motion";
import { limitOrbit, nearestInstrument, type Instrument, type InstrumentProjection } from "./hardware";

export default function InspectionOrbit({ angle, pins, projections, onPick }: {
  angle: MotionValue<number>;
  pins: RefObject<HTMLDivElement>;
  projections: RefObject<InstrumentProjection[]>;
  onPick: (key: Instrument) => void;
}) {
  const drag = useRef<{ id: number; x: number; y: number; initial: number; horizontal: boolean; pick: Instrument | null } | null>(
    null,
  );
  function hit(event: PointerEvent<HTMLDivElement>) {
    const rect = pins.current?.getBoundingClientRect();
    if (!rect || !projections.current) return null;
    return nearestInstrument(projections.current, event.clientX - rect.left, event.clientY - rect.top,
      event.pointerType === "mouse" ? 23 : 30);
  }
  const [degrees, setDegrees] = useState(0);
  const turn = (value: number) => {
    const result = limitOrbit(value);
    angle.set(result);
    setDegrees(Math.round(result));
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return (
    <div
      className="inspection-orbit"
      role="slider"
      tabIndex={0}
      aria-label="Rotate the payload"
      aria-valuenow={degrees}
      aria-valuemin={-65}
      aria-valuemax={65}
      aria-valuetext={
        degrees === 0 ? "Centered" : Math.abs(degrees) + " degrees " + (degrees < 0 ? "left" : "right")
      }
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          initial: angle.get(),
          horizontal: false,
          pick: hit(event),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start) {
          if (event.pointerType === "mouse") event.currentTarget.style.cursor = hit(event) ? "pointer" : "";
          return;
        }
        if (start.id !== event.pointerId) return;
        const dx = event.clientX - start.x,
          dy = event.clientY - start.y;
        if (Math.hypot(dx,dy) > 7) start.pick = null;
        if (!start.horizontal && (Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(dy))) return;
        start.horizontal = true;
        event.currentTarget.style.cursor = "";
        turn(start.initial + (dx * 180) / event.currentTarget.clientWidth);
      }}
      onPointerCancel={release}
      onPointerUp={event => {
        const start = drag.current;
        if (start?.id === event.pointerId && start.pick && !start.horizontal
          && Math.hypot(event.clientX-start.x, event.clientY-start.y) <= 7) onPick(start.pick);
        release(event);
      }}
      onLostPointerCapture={release}
      onDoubleClick={() => turn(0)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") turn(degrees - 10);
        else if (event.key === "ArrowRight" || event.key === "ArrowUp") turn(degrees + 10);
        else if (event.key === "Home") turn(-65);
        else if (event.key === "End") turn(65);
        else if (event.key === "Enter" || event.key === " ") turn(0);
        else return;
        event.preventDefault();
      }}
    >
      <span aria-hidden="true">
        <MoveHorizontal size={18} strokeWidth={1.6} />
        {degrees === 0 ? "Drag to rotate" : (degrees > 0 ? "+" : "") + degrees + "°"}
      </span>
    </div>
  );
}
