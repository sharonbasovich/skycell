export const instruments = {
  compute: { name: "Computer", text: "A Raspberry Pi ran our Python flight software and assembled the readings into packets." },
  sensor: { name: "Sensors", text: "A GPS receiver tracked position while environmental sensors monitored conditions inside the box." },
  radio: { name: "Radio", text: "A 915 MHz LoRa radio sent packets through Meshtastic. Our software reconnected after a dropped link." },
  power: { name: "Power", text: "The converter struggled at startup, so we switched to a power bank before launch." },
};

export type Instrument = keyof typeof instruments;
export const instrumentKeys = Object.keys(instruments) as Instrument[];

/** Workbench photo centres and magnification. The two smaller connected
 * boards are shown in context rather than identified as specific devices. */
export const workbench: Record<Instrument, readonly [number, number, number]> = {
  compute: [.411, .561, 1.48],
  power: [.316, .188, 1.85],
  radio: [.63, .257, 1.38],
  sensor: [.414, .755, 1.26],
};

export type InstrumentProjection = { x: number; y: number; instrument: Instrument };
export type InstrumentPin = InstrumentProjection & { anchorX: number; anchorY: number };

// Resolve collisions in projected pixels. Start afresh at the physical
// anchors each frame so a reversed orbit never accumulates a displacement.
export function separatePins(pins: InstrumentPin[]) {
  for (const pin of pins) {
    pin.x = pin.anchorX;
    pin.y = pin.anchorY;
  }
  for (let pass = 0; pass < 10; pass++) {
    let settled = true;
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) {
      const a = pins[i], b = pins[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const distance = Math.hypot(dx,dy);
      if (distance >= 43.99) continue;
      const shift = (44 - distance) / 2;
      const x = distance < .01 ? 0 : dx * shift / distance;
      const y = distance < .01 ? shift : dy * shift / distance;
      a.x -= x; a.y -= y;
      b.x += x; b.y += y;
      settled = false;
    }
    if (settled) break;
  }
}
export function nearestInstrument(points: InstrumentProjection[], x: number, y: number, radius: number) {
  let nearest: Instrument | null = null;
  for (const point of points) {
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance < radius) {
      nearest = point.instrument;
      radius = distance;
    }
  }
  return nearest;
}

export const limitOrbit = (degrees:number) => Math.max(-65, Math.min(65, degrees));
