import { dabCoverage, pixelCoverage } from './dab';
import type { BrushOptions } from './options';
import type { Point } from '../../lib/geometry';

export type TipOptions = Pick<BrushOptions, 'size' | 'hardness'> & Partial<BrushOptions>;
export const TIP_SIDE = 128;

// 图片笔尖的方形边角在旋转后可能越过外接圆。
export function tipExtent(o: TipOptions) {
  if (o.size === 1) return 0.5;
  if (o.tip && o.angle) return o.size * Math.SQRT1_2;
  return o.size / 2 + (o.pencil ? 0 : 0.5);
}

export function sampleTip(o: TipOptions) {
  const r = o.size / 2,
    h = o.hardness / 100;
  const angle = ((o.angle ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const ratio = Math.max(1 / o.size, (o.roundness ?? 100) / 100);
  const tip = o.tip;
  return (dx: number, dy: number) => {
    if (o.size === 1) return 1;
    const u = cos * dx + sin * dy,
      v = (-sin * dx + cos * dy) / ratio;
    if (tip) {
      const x = Math.floor((u / o.size + 0.5) * TIP_SIDE),
        y = Math.floor((v / o.size + 0.5) * TIP_SIDE);
      if (x < 0 || y < 0 || x >= TIP_SIDE || y >= TIP_SIDE) return 0;
      return tip[y * TIP_SIDE + x]! / 255;
    }
    return o.pencil ? dabCoverage(u, v, r, 1) : pixelCoverage(u, v, r, h);
  };
}

// 由位置生成固定颗粒，避免预览、跨块和重复盖印时纹理跳变。
export function noise(x: number, y: number) {
  let value = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

export function scatterPoint(point: Point, size: number, scatter: number, index: number) {
  if (!scatter) return point;
  const scale = (size * scatter) / 100;
  return {
    x: point.x + (noise(index, 1) - 0.5) * scale,
    y: point.y + (noise(index, 2) - 0.5) * scale,
  };
}
