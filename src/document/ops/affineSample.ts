import { aabbOf, type TransformBox } from '../../lib/affine';
import { intersectRect, type Rect } from '../../lib/geometry';
import { Selection } from '../Selection';
import type { PixelBlock } from '../surface';

/**
 * 把源矩形上的像素按当前变换框双线性采样到 dest（文档坐标）。
 * 源矩形外视为透明；结果与 dest 做预乘 src-over。
 */
export function stampAffine(
  dest: PixelBlock,
  destRect: Rect,
  src: PixelBlock,
  srcRect: Rect,
  box: TransformBox,
): void {
  if (Math.abs(box.width) < 1e-8 || Math.abs(box.height) < 1e-8) return;
  const hit = intersectRect(destRect, aabbOf(box));
  if (!hit) return;
  const cos = Math.cos(box.rotation);
  const sin = Math.sin(box.rotation);
  const sx = srcRect.width / box.width;
  const sy = srcRect.height / box.height;
  const x0 = hit.x - destRect.x;
  const y0 = hit.y - destRect.y;
  for (let y = 0; y < hit.height; y++) {
    const wy = hit.y + y + 0.5 - box.cy;
    for (let x = 0; x < hit.width; x++) {
      const wx = hit.x + x + 0.5 - box.cx;
      const lx = wx * cos + wy * sin;
      const ly = -wx * sin + wy * cos;
      const u = lx * sx + srcRect.width / 2 - 0.5;
      const v = ly * sy + srcRect.height / 2 - 0.5;
      const sample = bilinear(src, u, v);
      if (!sample) continue;
      const di = ((y0 + y) * dest.width + (x0 + x)) * 4;
      blend(dest.data, di, sample);
    }
  }
}

export function warpSelection(selection: Selection, srcRect: Rect, box: TransformBox): Selection {
  const out = new Uint8Array(selection.width * selection.height);
  if (Math.abs(box.width) < 1e-8 || Math.abs(box.height) < 1e-8) {
    return Selection.fromMask(selection.width, selection.height, out);
  }
  const aabb = aabbOf(box);
  const x0 = Math.max(0, aabb.x);
  const y0 = Math.max(0, aabb.y);
  const x1 = Math.min(selection.width, aabb.x + aabb.width);
  const y1 = Math.min(selection.height, aabb.y + aabb.height);
  const cos = Math.cos(box.rotation);
  const sin = Math.sin(box.rotation);
  const sx = srcRect.width / box.width;
  const sy = srcRect.height / box.height;
  for (let y = y0; y < y1; y++) {
    const wy = y + 0.5 - box.cy;
    const row = y * selection.width;
    for (let x = x0; x < x1; x++) {
      const wx = x + 0.5 - box.cx;
      const lx = wx * cos + wy * sin;
      const ly = -wx * sin + wy * cos;
      const u = lx * sx + srcRect.width / 2;
      const v = ly * sy + srcRect.height / 2;
      out[row + x] = sampleMask(selection, srcRect.x + u, srcRect.y + v);
    }
  }
  return Selection.fromMask(selection.width, selection.height, out);
}

function sampleMask(selection: Selection, fx: number, fy: number): number {
  const u = fx - 0.5;
  const v = fy - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const tx = u - x0;
  const ty = v - y0;
  const c00 = selection.valueAt(x0, y0);
  const c10 = selection.valueAt(x0 + 1, y0);
  const c01 = selection.valueAt(x0, y0 + 1);
  const c11 = selection.valueAt(x0 + 1, y0 + 1);
  return Math.round(
    c00 * (1 - tx) * (1 - ty) + c10 * tx * (1 - ty) + c01 * (1 - tx) * ty + c11 * tx * ty,
  );
}

function bilinear(src: PixelBlock, u: number, v: number): [number, number, number, number] | null {
  if (u <= -1 || v <= -1 || u >= src.width || v >= src.height) return null;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const tx = u - x0;
  const ty = v - y0;
  const c00 = premul(src, x0, y0);
  const c10 = premul(src, x0 + 1, y0);
  const c01 = premul(src, x0, y0 + 1);
  const c11 = premul(src, x0 + 1, y0 + 1);
  if (!c00 && !c10 && !c01 && !c11) return null;
  const top = lerp(c00, c10, tx);
  const bot = lerp(c01, c11, tx);
  const p = lerp(top, bot, ty);
  if (p[3] < 0.5) return null;
  const inv = 255 / p[3];
  return [p[0] * inv, p[1] * inv, p[2] * inv, p[3]];
}

function premul(src: PixelBlock, x: number, y: number): [number, number, number, number] | null {
  if (x < 0 || y < 0 || x >= src.width || y >= src.height) return null;
  const i = (y * src.width + x) * 4;
  const a = src.data[i + 3] ?? 0;
  if (a === 0) return [0, 0, 0, 0];
  const m = a / 255;
  return [(src.data[i] ?? 0) * m, (src.data[i + 1] ?? 0) * m, (src.data[i + 2] ?? 0) * m, a];
}

function lerp(
  a: [number, number, number, number] | null,
  b: [number, number, number, number] | null,
  t: number,
): [number, number, number, number] {
  const A = a ?? [0, 0, 0, 0];
  const B = b ?? [0, 0, 0, 0];
  return [
    A[0] + (B[0] - A[0]) * t,
    A[1] + (B[1] - A[1]) * t,
    A[2] + (B[2] - A[2]) * t,
    A[3] + (B[3] - A[3]) * t,
  ];
}

function blend(data: Uint8ClampedArray, di: number, src: [number, number, number, number]): void {
  const sa = src[3] / 255;
  if (sa <= 0) return;
  const da = (data[di + 3] ?? 0) / 255;
  const outA = sa + da * (1 - sa);
  const inv = da * (1 - sa);
  data[di] = Math.round((src[0] * sa + (data[di] ?? 0) * inv) / outA);
  data[di + 1] = Math.round((src[1] * sa + (data[di + 1] ?? 0) * inv) / outA);
  data[di + 2] = Math.round((src[2] * sa + (data[di + 2] ?? 0) * inv) / outA);
  data[di + 3] = Math.round(outA * 255);
}
