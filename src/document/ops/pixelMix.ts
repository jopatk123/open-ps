import type { RGBA } from '../../lib/color';

/** 按 t 在预乘 alpha 空间从 from 插值到 to，写入 dest[di]。 */
export function mixPremul(
  dest: Uint8ClampedArray,
  di: number,
  from: ArrayLike<number>,
  fi: number,
  to: ArrayLike<number>,
  ti: number,
  t: number,
): void {
  if (t <= 0) {
    dest[di] = from[fi] ?? 0;
    dest[di + 1] = from[fi + 1] ?? 0;
    dest[di + 2] = from[fi + 2] ?? 0;
    dest[di + 3] = from[fi + 3] ?? 0;
    return;
  }
  if (t >= 1) {
    dest[di] = to[ti] ?? 0;
    dest[di + 1] = to[ti + 1] ?? 0;
    dest[di + 2] = to[ti + 2] ?? 0;
    dest[di + 3] = to[ti + 3] ?? 0;
    return;
  }
  const fa = (from[fi + 3] ?? 0) / 255;
  const ta = (to[ti + 3] ?? 0) / 255;
  const keep = 1 - t;
  const outA = fa * keep + ta * t;
  dest[di + 3] = Math.round(outA * 255);
  if (outA <= 0) {
    dest[di] = 0;
    dest[di + 1] = 0;
    dest[di + 2] = 0;
    return;
  }
  dest[di] = Math.round(((from[fi] ?? 0) * fa * keep + (to[ti] ?? 0) * ta * t) / outA);
  dest[di + 1] = Math.round(((from[fi + 1] ?? 0) * fa * keep + (to[ti + 1] ?? 0) * ta * t) / outA);
  dest[di + 2] = Math.round(((from[fi + 2] ?? 0) * fa * keep + (to[ti + 2] ?? 0) * ta * t) / outA);
}

export function fadePixelAlpha(data: Uint8ClampedArray, i: number, keep: number): void {
  if (keep >= 1) return;
  if (keep <= 0) {
    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 0;
    return;
  }
  const a = Math.round((data[i + 3] ?? 0) * keep);
  data[i + 3] = a;
  if (a === 0) {
    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
  }
}

export function srcOverColor(data: Uint8ClampedArray, i: number, color: RGBA, t: number): void {
  const sa = (color.a / 255) * Math.max(0, Math.min(1, t));
  if (sa <= 0) return;
  const da = (data[i + 3] ?? 0) / 255;
  const outA = sa + da * (1 - sa);
  data[i] = Math.round((color.r * sa + (data[i] ?? 0) * da * (1 - sa)) / outA);
  data[i + 1] = Math.round((color.g * sa + (data[i + 1] ?? 0) * da * (1 - sa)) / outA);
  data[i + 2] = Math.round((color.b * sa + (data[i + 2] ?? 0) * da * (1 - sa)) / outA);
  data[i + 3] = Math.round(outA * 255);
}
