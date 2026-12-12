export const instruments = {
  compute: { name: "Computer", text: "A Raspberry Pi ran our Python flight software and assembled the readings into packets." },
  sensor: { name: "Sensors", text: "A GPS receiver tracked position while environmental sensors monitored conditions inside the box." },
  radio: { name: "Radio", text: "A 915 MHz LoRa radio sent packets through Meshtastic. Our software reconnected after a dropped link." },
  power: { name: "Power", text: "The converter struggled at startup, so we switched to a power bank before launch." },
};

export type Instrument = keyof typeof instruments;

export const limitOrbit = (degrees:number) => Math.max(-65, Math.min(65, degrees));
