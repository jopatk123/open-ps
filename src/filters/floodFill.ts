import { finishCoverage } from './floodCoverage';
import type { Rect } from '../lib/geometry';
/** 超过该像素数的洪水填充放到 Worker，避免卡住界面（ARCHITECTURE §8.2）。 */
export const FLOOD_FILL_WORKER_PIXELS = 4_000_000;

export interface FloodFillInput {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  x: number;
  y: number;
  tolerance: number;
  contiguous: boolean;
  selection?: Uint8Array<ArrayBuffer>;
  antiAlias?: boolean;
  expand?: number;
}

export function shouldOffloadFloodFill(pixelCount: number): boolean {
  return pixelCount > FLOOD_FILL_WORKER_PIXELS;
}

export function colorMatches(
  data: Uint8ClampedArray | Uint8Array,
  index: number,
  seedR: number,
  seedG: number,
  seedB: number,
  seedA: number,
  tolerance: number,
): boolean {
  const i = index * 4;
  if (!seedA && !data[i + 3]) return true;
  const dr = Math.abs((data[i] ?? 0) - seedR);
  const dg = Math.abs((data[i + 1] ?? 0) - seedG);
  const db = Math.abs((data[i + 2] ?? 0) - seedB);
  const da = Math.abs((data[i + 3] ?? 0) - seedA);
  return Math.max(dr, dg, db, da) <= tolerance;
}

export interface FloodResult {
  mask: Uint8Array;
  bounds: Rect | null;
}

/** 按扫描段记录范围，避免写回前再次遍历整个图层。 */
export function floodFillRegion(
  input: FloodFillInput,
  onProgress?: (value: number) => void,
): FloodResult {
  const { data, width: w, height: h, contiguous, selection } = input;
  const mask = new Uint8Array(w * h);
  const sx = Math.floor(input.x),
    sy = Math.floor(input.y);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return { mask, bounds: null };
  const seed = sy * w + sx;
  if (selection && !selection[seed]) return { mask, bounds: null };
  const tol = Math.max(0, Math.min(255, Math.round(input.tolerance)));
  const r = data[seed * 4]!,
    g = data[seed * 4 + 1]!,
    b = data[seed * 4 + 2]!,
    a = data[seed * 4 + 3]!;
  const match = (i: number) =>
    (!selection || !!selection[i]) && colorMatches(data, i, r, g, b, a, tol);
  let left = w,
    right = -1,
    top = h,
    bottom = -1;
  function include(x0: number, x1: number, y: number) {
    left = Math.min(left, x0);
    right = Math.max(right, x1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (contiguous) fillContiguous(mask, w, h, sx, sy, match, include, onProgress);
  else fillGlobal(mask, w, h, match, include, onProgress);
  const bounds = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
  const result = finishCoverage(mask, bounds, input, tol);
  onProgress?.(1);
  return result;
}

function fillGlobal(
  mask: Uint8Array,
  w: number,
  h: number,
  match: (i: number) => boolean,
  include: (x0: number, x1: number, y: number) => void,
  onProgress?: (value: number) => void,
): void {
  const total = w * h;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let first = w,
      last = -1;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (match(i)) {
        mask[i] = 255;
        first = Math.min(first, x);
        last = x;
      }
    }
    if (last >= 0) include(first, last, y);
    if (onProgress && (y & 31) === 31) onProgress((row + w) / total);
  }
}

function fillContiguous(
  mask: Uint8Array,
  w: number,
  h: number,
  sx: number,
  sy: number,
  match: (i: number) => boolean,
  include: (x0: number, x1: number, y: number) => void,
  onProgress?: (value: number) => void,
): void {
  const seed = sy * w + sx;
  if (!match(seed)) return;
  const stack = [seed];
  const total = w * h;
  let filled = 0;
  while (stack.length) {
    const start = stack.pop()!;
    if (mask[start]) continue;
    const y = (start / w) | 0;
    let x0 = start % w;
    while (x0 > 0 && !mask[y * w + x0 - 1] && match(y * w + x0 - 1)) x0--;
    let x1 = start % w;
    while (x1 < w - 1 && !mask[y * w + x1 + 1] && match(y * w + x1 + 1)) x1++;
    include(x0, x1, y);
    mask.fill(255, y * w + x0, y * w + x1 + 1);
    filled += x1 - x0 + 1;
    if (y > 0) pushSpans(stack, mask, w, y - 1, x0, x1, match);
    if (y < h - 1) pushSpans(stack, mask, w, y + 1, x0, x1, match);
    if (onProgress && (filled & 0x1ffff) === 0) onProgress(Math.min(0.99, filled / total));
  }
}

function pushSpans(
  stack: number[],
  mask: Uint8Array,
  w: number,
  y: number,
  x0: number,
  x1: number,
  match: (i: number) => boolean,
): void {
  let span = false;
  const row = y * w;
  for (let x = x0; x <= x1; x++) {
    const i = row + x;
    const ok = !mask[i] && match(i);
    if (ok && !span) {
      stack.push(i);
      span = true;
    } else if (!ok) span = false;
  }
}
