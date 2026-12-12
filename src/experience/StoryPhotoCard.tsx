import type { PointerEvent } from "react";
import { Maximize2 } from "lucide-react";

export interface StoryPhoto {
  src: string;
  preview: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
}

function tiltCard(event: PointerEvent<HTMLButtonElement>) {
  if (event.pointerType !== "mouse") return;
  const card = event.currentTarget;
  const { left, top, width, height } = card.getBoundingClientRect();
  const x = (event.clientX - left) / width - .5;
  const y = (event.clientY - top) / height - .5;
  card.style.setProperty("--photo-tilt-x", `${-y * 16}deg`);
  card.style.setProperty("--photo-tilt-y", `${x * 20}deg`);
}

function resetTilt(event: PointerEvent<HTMLButtonElement>) {
  event.currentTarget.style.removeProperty("--photo-tilt-x");
  event.currentTarget.style.removeProperty("--photo-tilt-y");
}

export default function StoryPhotoCard({ photo, tabIndex, onOpen, crop, marked }: {
  photo: StoryPhoto;
  crop?: readonly [number, number, number];
  marked?: boolean;
  tabIndex: number;
  onOpen: (button: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className="story-photo-card"
      tabIndex={tabIndex}
      aria-label={`Enlarge photo: ${photo.alt}`}
      aria-haspopup="dialog"
      onClick={event => onOpen(event.currentTarget)}
      onPointerMove={tiltCard}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
    >
      <span className="story-photo-mount">
        {crop ? <span className="workbench-window">
          <img src={photo.preview} alt={photo.alt} width={photo.width} height={photo.height} loading="lazy" decoding="async"
            style={{ transform: `scale(${crop[2]}) translate(${-100*crop[0]}%,${-100*crop[1]}%)` }} />
          {marked && <span key={crop[0]} className="workbench-focus" aria-hidden="true" />}
        </span> : <img src={photo.preview} alt={photo.alt} width={photo.width} height={photo.height} loading="lazy" decoding="async" />}
        <span className="story-photo-expand" aria-hidden="true"><Maximize2 size={13} strokeWidth={1.6} /></span>
      </span>
    </button>
  );
}
