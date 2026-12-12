import { CanvasTexture, SRGBColorSpace } from "three";

/** Solder mask, pads and printed detail for the illustrated computer.
 * Coordinates in millimetres match PayloadReveal's local X/Z part positions.
 * Keep fine detail on a single mipmapped face instead of hundreds of meshes. */
export function boardSurface() {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(canvas.width / 162, canvas.height / 100);
  ctx.translate(81, 50);
  ctx.fillStyle = "#145744";
  ctx.fillRect(-81, -50, 162, 100);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const route = (color: string, width: number, ...points: number[]) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.stroke();
  };
  const pad = (x: number, z: number, r: number, color: string) => {
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(x, z, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  const via = (x: number, z: number) => {
    pad(x, z, .54, "#87b28c");
    pad(x, z, .29, "#103b32");
  };
  // Matched fan-outs from the processor, with parallel tracks on the mask.
  for (let i = 0; i < 20; i++) {
    const pin = -42 + i * 5.5;
    const channel = (i - 10) * 1.3 - 3;
    const stop = -28 + Math.abs(i - 9) * .78;
    route("#0c4939", 1.08, pin, -35, pin, stop, channel, stop + 11, channel, -4);
    route("#46896a", .38, pin, -35, pin, stop, channel, stop + 11, channel, -4);
    via(pin, stop);
    for (const z of [-44, -38]) {
      pad(pin, z, 1.55, "#be9a55");
      pad(pin, z, .64, "#23382d");
    }
  }
  for (let i = 0; i < 13; i++) {
    const x = -25 + i * 1.24, y = 12 + i * .92;
    route("#3b8467", .48, x, 0, x, y, x - 10, y + 10, -50, y + 10);
    via(-50, y + 10);
    route("#438364", .43, 8, -9 + i, 26 + i, -9 + i, 35 + i, i, 35 + i, 17);
    via(35 + i, 17);
    route("#41876a", .4, -60, -20 + i, -40, -20 + i, -31, -11 + i, -14, -11 + i);
  }
  for (let i = 0; i < 8; i++) {
    const y = i * 1.25 + 15;
    route("#397e60", .45, 1 + i, 4, 1 + i, y, 6 + i, y + 5, 11 + i, y + 5, 11 + i, 33);
    via(11 + i, 33);
  }
  const print = "#d8e4d6";
  ctx.strokeStyle = print;
  ctx.lineWidth = .32;
  for (const [x,y,w,h] of [[-26,-23,40,36],[34,-14,22,28],[-48,-47,116,12],
    [-46,31,94,11],[-38,-2,8,15],[23,-29,43,9]]) ctx.strokeRect(x,y,w,h);
  ctx.fillStyle = print;
  ctx.font = "bold 3.4px monospace";
  ctx.fillText("SkyCell", 51, 27);
  ctx.font = "bold 2px monospace";
  for (const [text,x,y] of [["40",64,-32],["1",-47,-32],["U1",-25,16],["U2",51,17],["J1",-76,-13],
    ["J2",-76,11],["J3",-76,43],["PWR",63,42]] as const) ctx.fillText(text,x,y);
  for (const x of [-67, 67]) for (const y of [-39, 39]) {
    ctx.beginPath();
    ctx.arc(x,y,4.5,0,2*Math.PI);
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.name = "SkyCell computer / solder mask";
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
