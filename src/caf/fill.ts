import { blendEdges, encodeColor, linearChannel } from './blend';
import { findCoherentPatch } from './coherentPatch';
import { synthesize, type Synthesis } from './patchMatch';
import { makeLevel, reduce, unpremultiply, type FillImage, type Level } from './pyramid';

// Bound the search field and solver allocations for large crops. The finished
// work is still written at native resolution, using original source detail.
const MAX_WORK_PIXELS = 524_288;
const COARSE_SIDE = 64;

function restoreDetail(
  image: FillImage,
  { level, matches }: Synthesis,
  blended: Uint8ClampedArray,
  scale: number,
  onProgress: (value: number) => void,
) {
  const { width, height, pixels, mask } = image;
  const coarseWidth = level.width;
  const values = new Float64Array(4);
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(level.height - 1, (y + 0.5) / scale - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(y0 + 1, level.height - 1);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!mask[p]) continue;
      const fx = Math.max(0, Math.min(coarseWidth - 1, (x + 0.5) / scale - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(x0 + 1, coarseWidth - 1);
      const t = fx - x0;
      const u = fy - y0;
      const target = Math.floor(y / scale) * coarseWidth + Math.floor(x / scale);
      const matched = level.mask[target] ? matches[target]! : target;
      const sx = x + ((matched % coarseWidth) - (target % coarseWidth)) * scale;
      const sy = y + (((matched / coarseWidth) | 0) - ((target / coarseWidth) | 0)) * scale;
      const sample = sy * width + sx;
      const hasDetail =
        !!level.mask[target] && sx >= 0 && sx < width && sy >= 0 && sy < height && !mask[sample];
      for (let c = 0; c < 4; c++) {
        const a = linearChannel(blended, (y0 * coarseWidth + x0) * 4, c);
        const b = linearChannel(blended, (y0 * coarseWidth + x1) * 4, c);
        const d = linearChannel(blended, (y1 * coarseWidth + x0) * 4, c);
        const e = linearChannel(blended, (y1 * coarseWidth + x1) * 4, c);
        const base = (a + t * (b - a)) * (1 - u) + (d + t * (e - d)) * u;
        const detail = hasDetail
          ? linearChannel(pixels, sample * 4, c) - linearChannel(level.pixels, matched * 4, c)
          : 0;
        values[c] = base + detail;
      }
      const alpha = Math.max(0, Math.min(1, values[3]!));
      for (let c = 0; c < 3; c++) pixels[p * 4 + c] = encodeColor(values[c]!, alpha);
      pixels[p * 4 + 3] = alpha * 255;
    }
    if ((y + 1) % 64 === 0) onProgress((y + 1) / height);
  }
  onProgress(1);
}

function pickWorkingLevel(
  image: FillImage,
  maxWorkPixels: number,
): { scale: number; finest: Level } | null {
  let scale = 1;
  while (Math.ceil(image.width / scale) * Math.ceil(image.height / scale) > maxWorkPixels) {
    scale *= 2;
  }
  while (scale > 1) {
    const strict = makeLevel(reduce(image, scale));
    if (!strict.holes.length) return { scale: 1, finest: makeLevel(image) };
    if (strict.holes.length < strict.mask.length) return { scale, finest: strict };
    const kept = makeLevel(reduce(image, scale, 'all'));
    if (kept.holes.length === kept.mask.length) return null;
    if (kept.holes.length) return { scale, finest: kept };
    scale /= 2;
  }
  const finest = makeLevel(image);
  if (!finest.holes.length) return { scale: 1, finest };
  if (finest.holes.length === finest.mask.length) return null;
  return { scale: 1, finest };
}

export function contentAwareFill(
  image: FillImage,
  onProgress: (value: number) => void = () => {},
  maxWorkPixels = MAX_WORK_PIXELS,
  seed?: number,
): Uint8ClampedArray<ArrayBuffer> | null {
  const area = image.width * image.height;
  if (
    image.width < 1 ||
    image.height < 1 ||
    image.mask.length !== area ||
    image.pixels.length !== area * 4
  ) {
    throw new RangeError('智能填充像素块尺寸无效');
  }
  const working = pickWorkingLevel(image, maxWorkPixels);
  if (!working) return null;
  const { scale, finest } = working;
  if (!finest.holes.length) return image.pixels;
  onProgress(0.04);
  const synthesis =
    (seed ? null : findCoherentPatch(finest)) ?? synthesizePyramid(finest, onProgress, seed);
  unpremultiply(synthesis.guide, finest.holes);
  const endOfBlend = scale === 1 ? 1 : 0.92;
  const blended = blendEdges(synthesis, (value) => onProgress(0.75 + (endOfBlend - 0.75) * value));
  if (scale === 1) return blended;
  restoreDetail(image, synthesis, blended, scale, (value) => onProgress(0.92 + 0.08 * value));
  return image.pixels;
}

function synthesizePyramid(
  finest: Level,
  onProgress: (value: number) => void,
  seed?: number,
): Synthesis {
  const levels: Level[] = [finest];
  let level = finest;
  while (Math.max(level.width, level.height) > COARSE_SIDE) {
    level = makeLevel(reduce(level, 2));
    if (level.holes.length === level.mask.length) break;
    levels.push(level);
  }
  let synthesis: Synthesis | undefined;
  const total = levels.reduce((sum, current) => sum + current.holes.length, 0);
  let complete = 0;
  for (const current of levels.reverse()) {
    synthesis = synthesize(
      current,
      synthesis,
      (value) => onProgress(0.04 + 0.71 * ((complete + current.holes.length * value) / total)),
      seed,
    );
    complete += current.holes.length;
  }
  return synthesis!;
}
