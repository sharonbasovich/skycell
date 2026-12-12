import { MathUtils, Vector3 } from "three";

export const EARTH_RADIUS_KM = 6371;

/** Match foreground pixel density without allocating an unbounded HDR target. */
export function earthBackdropSize(width: number, height: number, pixelRatio: number, maxTextureSize = 4096): [number, number] {
  const w = Math.max(1, Number.isFinite(width) ? width : 1), h = Math.max(1, Number.isFinite(height) ? height : 1);
  const dpr = MathUtils.clamp(Number.isFinite(pixelRatio) ? pixelRatio : 1, 1, 1.25);
  const cap = Math.max(1, Math.min(w < 900 ? 1024 : 2048, maxTextureSize));
  const scale = Math.min(dpr, cap / Math.max(w, h));
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

/** The regional journey is a concept path; the APEX archive remains separate. */
export function sampleGeographicObserver(flightProgress: number, altitudeKm: number, cameraWorld: Vector3, output: Vector3): Vector3 {
  const p = Number.isFinite(flightProgress) ? MathUtils.clamp(flightProgress, 0, 1) : 0;
  const travel = p * p * (3 - 2 * p);
  const radius = EARTH_RADIUS_KM + Math.max(8, Number.isFinite(altitudeKm) ? altitudeKm : 8);
  const east = 66 * travel, north = 18 * travel;
  // Observer translation preserves the same spherical geometry for the
  // coastlines, cloud shell and atmosphere, instead of scrolling a map.
  const up = Math.sqrt(Math.max(radius * radius - east * east - north * north, 1));
  return output.set(east + cameraWorld.x * .001, up + cameraWorld.y * .001, north + cameraWorld.z * .001);
}

export interface CloudBank { center: readonly [number, number, number]; radius: readonly [number, number, number]; density: number; seed: number }

/** Fixed metre-space volumes along the beginning of the ascending route. */
export const CLOUD_BANKS: readonly CloudBank[] = [
  { center: [10, 2.5, 6], radius: [6.1, .77, 3.6], density: .55, seed: .21 },
  { center: [-8, 3, 3], radius: [9.2, .87, 3.9], density: .68, seed: .78 },
  { center: [-2, 7, -8], radius: [11, 1, 5], density: .56, seed: .39 },
  { center: [-13, -2.8, 2], radius: [15, 2.4, 9], density: .80, seed: .16 },
  { center: [13, -2.5, -8], radius: [17, 2.5, 11], density: .88, seed: .61 },
  { center: [-9, -7, -32], radius: [29, 3.8, 17], density: .83, seed: .37 },
  { center: [29, -10, -72], radius: [46, 5, 27], density: .76, seed: .81 },
  { center: [-62, -18, -130], radius: [77, 6, 42], density: .70, seed: .44 },
  { center: [72, -28, -230], radius: [139, 9, 76], density: .62, seed: .92 },
  { center: [-132, -44, -370], radius: [205, 13, 109], density: .59, seed: .08 },
] as const;

export function cloudVisibility(altitudeKm: number): number {
  return 1 - MathUtils.smoothstep(Number.isFinite(altitudeKm) ? altitudeKm : 8, 12.5, 18);
}

function latticeHash(x: number, y: number, z: number, period: number): number {
  const wx = ((x % period) + period) % period, wy = ((y % period) + period) % period, wz = ((z % period) + period) % period;
  let value = Math.imul(wx + 11, 374761393) ^ Math.imul(wy + 29, 668265263) ^ Math.imul(wz + 47, 2147483647);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

// Bake each distinct periodic lattice point once. One wrapped row per
// axis makes the eight corner accesses contiguous, including at a seam.
function lattice(period: number) {
  const stride = period + 1;
  const field = new Float64Array(stride ** 3);
  for (let z=0; z<=period; z++) for (let y=0; y<=period; y++) for (let x=0; x<=period; x++) {
    field[x + stride * (y + stride * z)] = latticeHash(x,y,z,period);
  }
  return { field, stride, period };
}

function periodicNoise(x: number, y: number, z: number, {field, stride, period}: ReturnType<typeof lattice>): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const tx = x - ix, ty = y - iy, tz = z - iz;
  const fx = tx * tx * (3 - 2 * tx), fy = ty * ty * (3 - 2 * ty), fz = tz * tz * (3 - 2 * tz);
  const a = ix % period + stride * (iy % period + stride * (iz % period));
  const b = a + stride, c = a + stride * stride, d = c + stride;
  const x00 = MathUtils.lerp(field[a], field[a+1], fx);
  const x10 = MathUtils.lerp(field[b], field[b+1], fx);
  const x01 = MathUtils.lerp(field[c], field[c+1], fx);
  const x11 = MathUtils.lerp(field[d], field[d+1], fx);
  return MathUtils.lerp(MathUtils.lerp(x00, x10, fy), MathUtils.lerp(x01, x11, fy), fz);
}

/** A local, deterministic 32 KiB volume; no new media download is needed. */
export function createCloudDensityVolume(size = 32): Uint8Array {
  const data = new Uint8Array(size * size * size);
  const low = lattice(4), middle = lattice(8), high = lattice(16);
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, w = z / size;
    const coarse = periodicNoise(u * 4, v * 4, w * 4, low);
    const detail = periodicNoise(u * 8 + 2.4, v * 8 + 1.3, w * 8 + 3.1, middle);
    const fine = periodicNoise(u * 16 + 5.7, v * 16 + 2.8, w * 16 + 4.6, high);
    data[x + size * (y + size * z)] = Math.round(MathUtils.clamp(coarse * .63 + detail * .27 + fine * .10, 0, 1) * 255);
  }
  return data;
}
