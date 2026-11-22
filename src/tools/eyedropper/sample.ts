import type { RGBA } from '../../lib/color';
import { readPixels, type Surface } from '../../document/surface';

export type SampleSize = 'point' | 'average3';

export function sampleSurface(
  surface: Surface,
  localX: number,
  localY: number,
  size: SampleSize,
): RGBA | null {
  const radius = size === 'average3' ? 1 : 0;
  const x0 = Math.floor(localX) - radius;
  const y0 = Math.floor(localY) - radius;
  const x1 = Math.floor(localX) + radius + 1;
  const y1 = Math.floor(localY) + radius + 1;
  const sx = Math.max(0, x0);
  const sy = Math.max(0, y0);
  const ex = Math.min(surface.width, x1);
  const ey = Math.min(surface.height, y1);
  if (ex <= sx || ey <= sy) return null;
  const block = readPixels(surface, { x: sx, y: sy, width: ex - sx, height: ey - sy });
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  let n = 0;
  for (let i = 0; i < block.data.length; i += 4) {
    r += block.data[i] ?? 0;
    g += block.data[i + 1] ?? 0;
    b += block.data[i + 2] ?? 0;
    a += block.data[i + 3] ?? 0;
    n += 1;
  }
  if (n === 0) return null;
  return {
    r: Math.round(r / n),
    g: Math.round(g / n),
    b: Math.round(b / n),
    a: Math.round(a / n),
  };
}
