import type { RGBA } from '../../lib/color';
import type { Point, Rect } from '../../lib/geometry';
import type { PixelBlock } from '../surface';

/** 把覆盖度一次性以 stroke 不透明度叠到图层像素上（笔触内不累加）。 */
export function blendCoverage(
  dest: PixelBlock,
  destRect: Rect,
  coverage: Uint8Array,
  coverageRect: Rect,
  color: RGBA,
  opacity: number,
): void {
  const x0 = Math.max(destRect.x, coverageRect.x);
  const y0 = Math.max(destRect.y, coverageRect.y);
  const x1 = Math.min(destRect.x + destRect.width, coverageRect.x + coverageRect.width);
  const y1 = Math.min(destRect.y + destRect.height, coverageRect.y + coverageRect.height);
  const op = Math.max(0, Math.min(1, opacity));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ci = (y - coverageRect.y) * coverageRect.width + (x - coverageRect.x);
      const cov = (coverage[ci] ?? 0) / 255;
      const sa = cov * op * (color.a / 255);
      if (sa <= 0) continue;
      const di = ((y - destRect.y) * dest.width + (x - destRect.x)) * 4;
      const da = (dest.data[di + 3] ?? 0) / 255;
      const outA = sa + da * (1 - sa);
      dest.data[di] = Math.round((color.r * sa + (dest.data[di] ?? 0) * da * (1 - sa)) / outA);
      dest.data[di + 1] = Math.round(
        (color.g * sa + (dest.data[di + 1] ?? 0) * da * (1 - sa)) / outA,
      );
      dest.data[di + 2] = Math.round(
        (color.b * sa + (dest.data[di + 2] ?? 0) * da * (1 - sa)) / outA,
      );
      dest.data[di + 3] = Math.round(outA * 255);
    }
  }
}

/**
 * 按覆盖度把快照中的源像素插值到目标（含 alpha）。
 * 源点在图层外视为透明，硬笔可因此擦除。
 */
export function blendCloneCoverage(
  dest: PixelBlock,
  destRect: Rect,
  coverage: Uint8Array,
  coverageRect: Rect,
  source: PixelBlock,
  sourceOrigin: Point,
  offset: Point,
  opacity: number,
): void {
  const x0 = Math.max(destRect.x, coverageRect.x);
  const y0 = Math.max(destRect.y, coverageRect.y);
  const x1 = Math.min(destRect.x + destRect.width, coverageRect.x + coverageRect.width);
  const y1 = Math.min(destRect.y + destRect.height, coverageRect.y + coverageRect.height);
  const tScale = Math.max(0, Math.min(1, opacity));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ci = (y - coverageRect.y) * coverageRect.width + (x - coverageRect.x);
      const t = ((coverage[ci] ?? 0) / 255) * tScale;
      if (t <= 0) continue;
      const di = ((y - destRect.y) * dest.width + (x - destRect.x)) * 4;
      const src = sampleLayer(
        source,
        sourceOrigin,
        Math.floor(x + offset.x),
        Math.floor(y + offset.y),
      );
      dest.data[di] = lerpChannel(dest.data[di] ?? 0, src[0], t);
      dest.data[di + 1] = lerpChannel(dest.data[di + 1] ?? 0, src[1], t);
      dest.data[di + 2] = lerpChannel(dest.data[di + 2] ?? 0, src[2], t);
      dest.data[di + 3] = lerpChannel(dest.data[di + 3] ?? 0, src[3], t);
    }
  }
}

function sampleLayer(
  source: PixelBlock,
  origin: Point,
  docX: number,
  docY: number,
): readonly [number, number, number, number] {
  const lx = docX - origin.x;
  const ly = docY - origin.y;
  if (lx < 0 || ly < 0 || lx >= source.width || ly >= source.height) return [0, 0, 0, 0];
  const i = (ly * source.width + lx) * 4;
  return [
    source.data[i] ?? 0,
    source.data[i + 1] ?? 0,
    source.data[i + 2] ?? 0,
    source.data[i + 3] ?? 0,
  ];
}

function lerpChannel(from: number, to: number, t: number): number {
  return Math.round(from + (to - from) * t);
}
