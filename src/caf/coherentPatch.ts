import type { Synthesis } from './patchMatch';
import { premultiply, type Level } from './pyramid';

// A whole-region translation is useful when an intact piece of the same
// structure is available, such as a wall seam or a repeating pattern. Match
// against the visible ring and only accept a close match.
export function findCoherentPatch(level: Level): Synthesis | undefined {
  const { width, height, holes, mask, pixels } = level;
  if (holes.length < 6 || holes.length > mask.length / 3) return;
  let left = width;
  let right = 0;
  let top = (holes[0]! / width) | 0;
  let bottom = (holes[holes.length - 1]! / width) | 0;
  for (const p of holes) {
    const x = p % width;
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  left = Math.max(0, left - 2);
  right = Math.min(width - 1, right + 2);
  top = Math.max(0, top - 2);
  bottom = Math.min(height - 1, bottom + 2);
  if ((right - left + 1) * (bottom - top + 1) > mask.length / 2) return;

  const ring: number[] = [];
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const p = y * width + x;
      if (mask[p]) continue;
      if (
        (x > 0 && mask[p - 1]) ||
        (x + 1 < width && mask[p + 1]) ||
        (y > 0 && mask[p - width]) ||
        (y + 1 < height && mask[p + width]) ||
        (x > 1 && mask[p - 2]) ||
        (x + 2 < width && mask[p + 2]) ||
        (y > 1 && mask[p - 2 * width]) ||
        (y + 2 < height && mask[p + 2 * width])
      ) {
        ring.push(p);
      }
    }
  }
  if (ring.length < 8) return;
  const samples =
    ring.length <= 96
      ? ring
      : Array.from({ length: 96 }, (_, i) => ring[Math.floor((i * ring.length) / 96)]!);

  const stride = width + 1;
  const integral = new Int32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      sum += mask[y * width + x] ? 1 : 0;
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1]! + sum;
    }
  }

  const source = premultiply(pixels);
  const dx0 = -left;
  const dx1 = width - 1 - right;
  const dy0 = -top;
  const dy1 = height - 1 - bottom;
  const step = Math.max(1, Math.ceil(Math.sqrt(((dx1 - dx0 + 1) * (dy1 - dy0 + 1)) / 14_000)));
  // Keep a few candidates because a sampled offset can land one pixel away
  // from a much better alignment on a fine, high-contrast texture.
  const finalists: { dx: number; dy: number; cost: number }[] = [];
  function consider(dx: number, dy: number) {
    const a = (top + dy) * stride + left + dx;
    const b = (bottom + dy + 1) * stride + left + dx;
    const extent = right - left + 1;
    if (integral[b + extent]! - integral[b]! - integral[a + extent]! + integral[a]!) return;
    const shift = dy * width + dx;
    let error = 0;
    const cutoff = finalists.at(-1)?.cost ?? Infinity;
    for (const p of samples) {
      const q = (p + shift) * 4;
      for (let c = 0; c < 4; c++) {
        const diff = source[p * 4 + c]! - source[q + c]!;
        error += diff * diff;
      }
      if (finalists.length === 6 && error > cutoff) return;
    }
    const cost = error + (Math.abs(dx) + Math.abs(dy)) * samples.length * 0.06;
    const index = finalists.findIndex((entry) => cost < entry.cost);
    if (index >= 0) finalists.splice(index, 0, { dx, dy, cost });
    else if (finalists.length < 6) finalists.push({ dx, dy, cost });
    if (finalists.length > 6) finalists.pop();
  }

  for (let dy = dy0; dy <= dy1; dy += step) {
    for (let dx = dx0; dx <= dx1; dx += step) consider(dx, dy);
  }
  if (step > 1) {
    for (const { dx, dy } of [...finalists]) {
      for (let y = Math.max(dy0, dy - step); y <= Math.min(dy1, dy + step); y++) {
        for (let x = Math.max(dx0, dx - step); x <= Math.min(dx1, dx + step); x++) consider(x, y);
      }
    }
  }
  const best = finalists[0];
  if (!best || best.cost / (samples.length * 4) > 70) return;
  const shift = best.dy * width + best.dx;
  const guide = source.slice();
  const matches = new Int32Array(mask.length);
  for (const p of holes) {
    const q = p + shift;
    matches[p] = q;
    for (let c = 0; c < 4; c++) guide[p * 4 + c] = source[q * 4 + c]!;
  }
  return { level, guide, matches };
}
