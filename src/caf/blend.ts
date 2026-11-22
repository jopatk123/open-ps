import type { Synthesis } from './patchMatch';

const CLAMPED_SRGB = Float32Array.from({ length: 256 }, (_, value) => {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});

export function linearChannel(pixels: Uint8ClampedArray, index: number, channel: number): number {
  const alpha = pixels[index + 3]! / 255;
  return channel === 3 ? alpha : CLAMPED_SRGB[pixels[index + channel]!]! * alpha;
}

export function encodeColor(value: number, alpha: number): number {
  if (alpha <= 0.5 / 255) return 0;
  const linear = Math.max(0, Math.min(1, value / alpha));
  return 255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055);
}

const SCREEN = 0.025;
const ITERATIONS = 40;
const RELAXATION = 1.65;

export function blendEdges(
  { level, matches, guide }: Synthesis,
  onProgress: (value: number) => void,
): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, pixels, mask, holes } = level;
  const size = mask.length;
  const output = pixels.slice();
  const rhs = new Float32Array(size * 4);
  const correction = new Float32Array(size * 4);
  // An interior correction follows a screened Laplacian. Each known neighbor
  // pins the correction to the difference between the photograph and the
  // synthesized patch extrapolated across that edge.
  for (const p of holes) {
    const x = p % width;
    const y = (p / width) | 0;
    const sx = matches[p]! % width;
    const sy = (matches[p]! / width) | 0;
    for (let direction = 0; direction < 4; direction++) {
      const dx = direction === 0 ? -1 : direction === 1 ? 1 : 0;
      const dy = direction === 2 ? -1 : direction === 3 ? 1 : 0;
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      const delta = dx + dy * width;
      const q = p + delta;
      if (mask[q]) continue;
      const sample = matches[p]!;
      const neighbor = sample + delta;
      const validGradient =
        sx + dx >= 0 && sx + dx < width && sy + dy >= 0 && sy + dy < height && !mask[neighbor];
      for (let c = 0; c < 4; c++) {
        const gradient = validGradient
          ? linearChannel(pixels, neighbor * 4, c) - linearChannel(pixels, sample * 4, c)
          : 0;
        const index = p * 4 + c;
        rhs[index] =
          rhs[index]! + linearChannel(pixels, q * 4, c) - linearChannel(guide, p * 4, c) - gradient;
      }
    }
  }

  for (let pass = 0; pass < ITERATIONS; pass++) {
    let maxChange = 0;
    for (const p of holes) {
      const x = p % width;
      const left = x > 0;
      const right = x < width - 1;
      const top = p >= width;
      const bottom = p < size - width;
      const diagonal = Number(left) + Number(right) + Number(top) + Number(bottom) + SCREEN;
      const i = p * 4;
      for (let c = 0; c < 4; c++) {
        const index = i + c;
        const sum =
          rhs[index]! +
          (left ? correction[index - 4]! : 0) +
          (right ? correction[index + 4]! : 0) +
          (top ? correction[index - width * 4]! : 0) +
          (bottom ? correction[index + width * 4]! : 0);
        const change = RELAXATION * (sum / diagonal - correction[index]!);
        correction[index] = correction[index]! + change;
        maxChange = Math.max(maxChange, Math.abs(change));
      }
    }
    if (maxChange < 0.00025) break;
    if ((pass + 1) % 4 === 0) onProgress((pass + 1) / ITERATIONS);
  }

  for (const p of holes) {
    const i = p * 4;
    const alpha = Math.max(0, Math.min(1, linearChannel(guide, i, 3) + correction[i + 3]!));
    for (let c = 0; c < 3; c++) {
      output[i + c] = encodeColor(linearChannel(guide, i, c) + correction[i + c]!, alpha);
    }
    output[i + 3] = alpha * 255;
  }
  onProgress(1);
  return output;
}
