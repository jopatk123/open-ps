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
  const dr = Math.abs((data[i] ?? 0) - seedR);
  const dg = Math.abs((data[i + 1] ?? 0) - seedG);
  const db = Math.abs((data[i + 2] ?? 0) - seedB);
  const da = Math.abs((data[i + 3] ?? 0) - seedA);
  return Math.max(dr, dg, db, da) <= tolerance;
}

/**
 * 扫描线洪水填充（连续）或全图阈值（不连续）。
 * 返回与图像同尺寸的 mask：255 = 命中，0 = 未命中。
 */
export function floodFillMask(
  input: FloodFillInput,
  onProgress?: (value: number) => void,
): Uint8Array {
  const { data, width: w, height: h, contiguous } = input;
  const mask = new Uint8Array(w * h);
  const sx = Math.floor(input.x);
  const sy = Math.floor(input.y);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return mask;
  const tol = Math.max(0, Math.min(255, Math.round(input.tolerance)));
  const seed = sy * w + sx;
  const seedR = data[seed * 4] ?? 0;
  const seedG = data[seed * 4 + 1] ?? 0;
  const seedB = data[seed * 4 + 2] ?? 0;
  const seedA = data[seed * 4 + 3] ?? 0;
  const match = (i: number) => colorMatches(data, i, seedR, seedG, seedB, seedA, tol);
  if (contiguous) fillContiguous(mask, w, h, sx, sy, match, onProgress);
  else fillGlobal(mask, w, h, match, onProgress);
  onProgress?.(1);
  return mask;
}

function fillGlobal(
  mask: Uint8Array,
  w: number,
  h: number,
  match: (i: number) => boolean,
  onProgress?: (value: number) => void,
): void {
  const total = w * h;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (match(i)) mask[i] = 255;
    }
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
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      mask[i] = 255;
      filled++;
    }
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
