import type { RGBA } from '../../lib/color';
import type { Rect } from '../../lib/geometry';
import type { PixelBlock } from '../../document/surface';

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
