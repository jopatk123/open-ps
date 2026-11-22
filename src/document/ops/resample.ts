import type { PixelBlock } from '../surface';

export type ResampleMethod = 'nearest' | 'bilinear' | 'bicubic';

/**
 * 缩放 RGBA 缓冲。双线性 / 两次立方在预乘 alpha 下采样，避免透明边缘发黑。
 * 大比例缩小（非邻近）先反复减半，再缩到目标尺寸。
 */
export function resamplePixels(
  src: PixelBlock,
  destW: number,
  destH: number,
  method: ResampleMethod,
): PixelBlock {
  const tw = Math.max(1, Math.round(destW));
  const th = Math.max(1, Math.round(destH));
  if (src.width === tw && src.height === th) {
    return { data: new Uint8ClampedArray(src.data), width: tw, height: th };
  }
  if (method === 'nearest') return sampleNearest(src, tw, th);

  let cur: PixelBlock = { data: src.data, width: src.width, height: src.height };
  while (cur.width / 2 >= tw && cur.height / 2 >= th && (cur.width > tw || cur.height > th)) {
    const nw = Math.max(tw, Math.ceil(cur.width / 2));
    const nh = Math.max(th, Math.ceil(cur.height / 2));
    if (nw === cur.width && nh === cur.height) break;
    cur = method === 'bilinear' ? sampleBilinear(cur, nw, nh) : sampleBicubic(cur, nw, nh);
  }
  if (cur.width !== tw || cur.height !== th) {
    cur = method === 'bilinear' ? sampleBilinear(cur, tw, th) : sampleBicubic(cur, tw, th);
  }
  return cur;
}

function sampleNearest(src: PixelBlock, tw: number, th: number): PixelBlock {
  const data = new Uint8ClampedArray(tw * th * 4);
  const { width: sw, height: sh, data: s } = src;
  for (let y = 0; y < th; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / th));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / tw));
      const di = (y * tw + x) * 4;
      const si = (sy * sw + sx) * 4;
      data[di] = s[si]!;
      data[di + 1] = s[si + 1]!;
      data[di + 2] = s[si + 2]!;
      data[di + 3] = s[si + 3]!;
    }
  }
  return { data, width: tw, height: th };
}

function sampleBilinear(src: PixelBlock, tw: number, th: number): PixelBlock {
  const data = new Uint8ClampedArray(tw * th * 4);
  const { width: sw, height: sh } = src;
  for (let y = 0; y < th; y++) {
    const fy = ((y + 0.5) * sh) / th - 0.5;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = ((x + 0.5) * sw) / tw - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const c00 = premul(src, x0, y0);
      const c10 = premul(src, x0 + 1, y0);
      const c01 = premul(src, x0, y0 + 1);
      const c11 = premul(src, x0 + 1, y0 + 1);
      const top = lerp4(c00, c10, tx);
      const bot = lerp4(c01, c11, tx);
      writeUnpremul(data, (y * tw + x) * 4, lerp4(top, bot, ty));
    }
  }
  return { data, width: tw, height: th };
}

function sampleBicubic(src: PixelBlock, tw: number, th: number): PixelBlock {
  const data = new Uint8ClampedArray(tw * th * 4);
  const { width: sw, height: sh } = src;
  for (let y = 0; y < th; y++) {
    const fy = ((y + 0.5) * sh) / th - 0.5;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = ((x + 0.5) * sw) / tw - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const acc: [number, number, number, number] = [0, 0, 0, 0];
      for (let j = 0; j < 4; j++) {
        const wy = cubic(ty - (j - 1));
        for (let i = 0; i < 4; i++) {
          const wx = cubic(tx - (i - 1));
          const w = wx * wy;
          const p = premul(src, x0 + i - 1, y0 + j - 1);
          acc[0] += p[0] * w;
          acc[1] += p[1] * w;
          acc[2] += p[2] * w;
          acc[3] += p[3] * w;
        }
      }
      writeUnpremul(data, (y * tw + x) * 4, acc);
    }
  }
  return { data, width: tw, height: th };
}

function cubic(t: number, a = -0.5): number {
  const x = Math.abs(t);
  if (x < 1) return (a + 2) * x * x * x - (a + 3) * x * x + 1;
  if (x < 2) return a * x * x * x - 5 * a * x * x + 8 * a * x - 4 * a;
  return 0;
}

function premul(src: PixelBlock, x: number, y: number): [number, number, number, number] {
  const xx = x < 0 ? 0 : x >= src.width ? src.width - 1 : x;
  const yy = y < 0 ? 0 : y >= src.height ? src.height - 1 : y;
  const i = (yy * src.width + xx) * 4;
  const a = (src.data[i + 3] ?? 0) / 255;
  return [
    (src.data[i] ?? 0) * a,
    (src.data[i + 1] ?? 0) * a,
    (src.data[i + 2] ?? 0) * a,
    src.data[i + 3] ?? 0,
  ];
}

function lerp4(
  a: [number, number, number, number] | number[],
  b: [number, number, number, number] | number[],
  t: number,
): [number, number, number, number] {
  return [
    a[0]! + (b[0]! - a[0]!) * t,
    a[1]! + (b[1]! - a[1]!) * t,
    a[2]! + (b[2]! - a[2]!) * t,
    a[3]! + (b[3]! - a[3]!) * t,
  ];
}

function writeUnpremul(data: Uint8ClampedArray, i: number, p: number[]): void {
  const a = Math.max(0, Math.min(255, p[3]!));
  if (a < 0.5) {
    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 0;
    return;
  }
  const inv = 255 / a;
  data[i] = p[0]! * inv;
  data[i + 1] = p[1]! * inv;
  data[i + 2] = p[2]! * inv;
  data[i + 3] = a;
}
