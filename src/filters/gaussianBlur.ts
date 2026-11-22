import { blurPadding } from './params';

const BOX_PASSES = 3;
const SMALL_RADIUS = 2;

function premul(src: Uint8ClampedArray, dest: Float32Array): void {
  for (let i = 0; i < src.length; i += 4) {
    const a = (src[i + 3] ?? 0) / 255;
    dest[i] = (src[i] ?? 0) * a;
    dest[i + 1] = (src[i + 1] ?? 0) * a;
    dest[i + 2] = (src[i + 2] ?? 0) * a;
    dest[i + 3] = src[i + 3] ?? 0;
  }
}

function unpremul(src: Float32Array, dest: Uint8ClampedArray): void {
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] ?? 0;
    dest[i + 3] = a;
    if (a <= 0.5) {
      dest[i] = 0;
      dest[i + 1] = 0;
      dest[i + 2] = 0;
      continue;
    }
    const inv = 255 / a;
    dest[i] = (src[i] ?? 0) * inv;
    dest[i + 1] = (src[i + 1] ?? 0) * inv;
    dest[i + 2] = (src[i + 2] ?? 0) * inv;
  }
}

/** 用 n 次盒式模糊逼近标准差为 sigma 的高斯核，返回奇数窗口宽度。 */
export function boxesForGauss(sigma: number, n = BOX_PASSES): number[] {
  const s = Math.max(0, sigma);
  const wIdeal = Math.sqrt((12 * s * s) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl -= 1;
  if (wl < 1) wl = 1;
  const wu = wl + 2;
  const mIdeal = (12 * s * s - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.max(0, Math.min(n, Math.round(mIdeal)));
  const sizes = new Array<number>(n);
  for (let i = 0; i < n; i++) sizes[i] = i < m ? wl : wu;
  return sizes;
}

function boxBlurH(
  src: Float32Array,
  dest: Float32Array,
  w: number,
  h: number,
  radius: number,
): void {
  if (radius <= 0) {
    dest.set(src);
    return;
  }
  const window = radius * 2 + 1;
  const inv = 1 / window;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sa = 0;
    for (let k = -radius; k <= radius; k++) {
      const i = row + clampIndex(k, w) * 4;
      sr += src[i] ?? 0;
      sg += src[i + 1] ?? 0;
      sb += src[i + 2] ?? 0;
      sa += src[i + 3] ?? 0;
    }
    for (let x = 0; x < w; x++) {
      const o = row + x * 4;
      dest[o] = sr * inv;
      dest[o + 1] = sg * inv;
      dest[o + 2] = sb * inv;
      dest[o + 3] = sa * inv;
      const remove = row + clampIndex(x - radius, w) * 4;
      const add = row + clampIndex(x + radius + 1, w) * 4;
      sr += (src[add] ?? 0) - (src[remove] ?? 0);
      sg += (src[add + 1] ?? 0) - (src[remove + 1] ?? 0);
      sb += (src[add + 2] ?? 0) - (src[remove + 2] ?? 0);
      sa += (src[add + 3] ?? 0) - (src[remove + 3] ?? 0);
    }
  }
}

function boxBlurV(
  src: Float32Array,
  dest: Float32Array,
  w: number,
  h: number,
  radius: number,
): void {
  if (radius <= 0) {
    dest.set(src);
    return;
  }
  const window = radius * 2 + 1;
  const inv = 1 / window;
  const stride = w * 4;
  for (let x = 0; x < w; x++) {
    const col = x * 4;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sa = 0;
    for (let k = -radius; k <= radius; k++) {
      const i = clampIndex(k, h) * stride + col;
      sr += src[i] ?? 0;
      sg += src[i + 1] ?? 0;
      sb += src[i + 2] ?? 0;
      sa += src[i + 3] ?? 0;
    }
    for (let y = 0; y < h; y++) {
      const o = y * stride + col;
      dest[o] = sr * inv;
      dest[o + 1] = sg * inv;
      dest[o + 2] = sb * inv;
      dest[o + 3] = sa * inv;
      const remove = clampIndex(y - radius, h) * stride + col;
      const add = clampIndex(y + radius + 1, h) * stride + col;
      sr += (src[add] ?? 0) - (src[remove] ?? 0);
      sg += (src[add + 1] ?? 0) - (src[remove + 1] ?? 0);
      sb += (src[add + 2] ?? 0) - (src[remove + 2] ?? 0);
      sa += (src[add + 3] ?? 0) - (src[remove + 3] ?? 0);
    }
  }
}

function clampIndex(i: number, n: number): number {
  if (i < 0) return 0;
  if (i >= n) return n - 1;
  return i;
}

function boxPass(src: Float32Array, tmp: Float32Array, w: number, h: number, size: number): void {
  const radius = Math.max(0, (size - 1) >> 1);
  boxBlurH(src, tmp, w, h, radius);
  boxBlurV(tmp, src, w, h, radius);
}

function gaussKernel(sigma: number): Float32Array {
  const radius = blurPadding(sigma);
  const size = radius * 2 + 1;
  const kernel = new Float32Array(size);
  const s2 = 2 * sigma * sigma || 1;
  let sum = 0;
  for (let i = 0; i < size; i++) {
    const x = i - radius;
    const v = Math.exp((-x * x) / s2);
    kernel[i] = v;
    sum += v;
  }
  for (let i = 0; i < size; i++) kernel[i] = (kernel[i] ?? 0) / sum;
  return kernel;
}

function convH(
  src: Float32Array,
  dest: Float32Array,
  w: number,
  h: number,
  kernel: Float32Array,
  onRow?: (y: number) => void,
): void {
  const radius = (kernel.length - 1) >> 1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let k = 0; k < kernel.length; k++) {
        const weight = kernel[k] ?? 0;
        const i = row + clampIndex(x + k - radius, w) * 4;
        sr += (src[i] ?? 0) * weight;
        sg += (src[i + 1] ?? 0) * weight;
        sb += (src[i + 2] ?? 0) * weight;
        sa += (src[i + 3] ?? 0) * weight;
      }
      const o = row + x * 4;
      dest[o] = sr;
      dest[o + 1] = sg;
      dest[o + 2] = sb;
      dest[o + 3] = sa;
    }
    onRow?.(y);
  }
}

function convV(
  src: Float32Array,
  dest: Float32Array,
  w: number,
  h: number,
  kernel: Float32Array,
): void {
  const radius = (kernel.length - 1) >> 1;
  const stride = w * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const col = x * 4;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let k = 0; k < kernel.length; k++) {
        const weight = kernel[k] ?? 0;
        const i = clampIndex(y + k - radius, h) * stride + col;
        sr += (src[i] ?? 0) * weight;
        sg += (src[i + 1] ?? 0) * weight;
        sb += (src[i + 2] ?? 0) * weight;
        sa += (src[i + 3] ?? 0) * weight;
      }
      const o = y * stride + col;
      dest[o] = sr;
      dest[o + 1] = sg;
      dest[o + 2] = sb;
      dest[o + 3] = sa;
    }
  }
}

/**
 * 高斯模糊。半径视为标准差；小于 2 用可分离真实核，否则三次盒式近似。
 * 在预乘 alpha 上运算，避免透明边缘发黑。
 */
export function gaussianBlur(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const expected = w * h * 4;
  if (src.length !== expected) throw new Error('像素缓冲尺寸不匹配');
  const r = Math.max(0, radius);
  const out = new Uint8ClampedArray(expected);
  if (r === 0) {
    out.set(src);
    onProgress?.(1);
    return out;
  }
  const buf = new Float32Array(expected);
  const tmp = new Float32Array(expected);
  premul(src, buf);
  if (r < SMALL_RADIUS) {
    const kernel = gaussKernel(r);
    convH(buf, tmp, w, h, kernel, (y) => {
      if (onProgress && (y & 15) === 15) onProgress((y / h) * 0.5);
    });
    convV(tmp, buf, w, h, kernel);
  } else {
    const sizes = boxesForGauss(r);
    for (let i = 0; i < sizes.length; i++) {
      boxPass(buf, tmp, w, h, sizes[i]!);
      onProgress?.((i + 1) / sizes.length);
    }
  }
  unpremul(buf, out);
  onProgress?.(1);
  return out;
}
