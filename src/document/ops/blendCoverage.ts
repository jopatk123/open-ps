import { blendPixel, type BlendMode } from './blendModes';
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
  erase = false,
  mode: BlendMode = 'normal',
): void {
  const x0 = Math.max(destRect.x, coverageRect.x);
  const y0 = Math.max(destRect.y, coverageRect.y);
  const x1 = Math.min(destRect.x + destRect.width, coverageRect.x + coverageRect.width);
  const y1 = Math.min(destRect.y + destRect.height, coverageRect.y + coverageRect.height);
  const source =
    mode === 'normal' || erase ? null : new Uint8ClampedArray([color.r, color.g, color.b, color.a]);
  const op = Math.max(0, Math.min(1, opacity));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ci = (y - coverageRect.y) * coverageRect.width + (x - coverageRect.x);
      const cov = (coverage[ci] ?? 0) / 255;
      const sa = cov * op * (erase ? 1 : color.a / 255);
      if (sa <= 0) continue;
      const di = ((y - destRect.y) * dest.width + (x - destRect.x)) * 4;
      if (source) {
        blendPixel(dest.data, di, source, 0, cov * op, mode);
        continue;
      }
      const da = (dest.data[di + 3] ?? 0) / 255;
      if (erase) {
        const alpha = Math.round(255 * da * (1 - sa));
        if (!alpha) dest.data.fill(0, di, di + 4);
        else dest.data[di + 3] = alpha;
        continue;
      }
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
 * 按覆盖度在预乘 alpha 空间插值，避免透明像素的 RGB 污染边缘。
 * offset 为整数像素偏移，源点在图层外视为透明，硬笔可因此擦除。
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
  const dx = offset.x - sourceOrigin.x;
  const dy = offset.y - sourceOrigin.y;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ci = (y - coverageRect.y) * coverageRect.width + (x - coverageRect.x);
      const t = ((coverage[ci] ?? 0) / 255) * tScale;
      if (t <= 0) continue;
      const di = ((y - destRect.y) * dest.width + (x - destRect.x)) * 4;
      const sx = x + dx;
      const sy = y + dy;
      const si =
        sx >= 0 && sy >= 0 && sx < source.width && sy < source.height
          ? (sy * source.width + sx) * 4
          : -4;
      const fromWeight = (dest.data[di + 3] ?? 0) * (1 - t);
      const toWeight = (source.data[si + 3] ?? 0) * t;
      const alpha = fromWeight + toWeight;
      const outAlpha = Math.round(alpha);
      for (let channel = 0; channel < 3; channel++) {
        const from = dest.data[di + channel] ?? 0;
        const to = source.data[si + channel] ?? 0;
        dest.data[di + channel] =
          outAlpha > 0 ? Math.round((from * fromWeight + to * toWeight) / alpha) : 0;
      }
      dest.data[di + 3] = outAlpha;
    }
  }
}
