import { Selection } from '../document/Selection';
import { boxesForGauss } from './gaussianBlur';
import { blurPadding } from './params';

const SMALL_RADIUS = 2;

/**
 * 以高斯（小半径真核，大半径三次盒式）柔化选区边界。
 * 画布外视为未选中；只处理包围盒加边距，避免整幅大图空转。
 */
export function featherSelection(selection: Selection, radiusPx: number): Selection {
  const radius = Math.max(0, radiusPx);
  if (!Number.isFinite(radius) || radius === 0 || selection.isEmpty()) return selection;
  const pad = blurPadding(radius);
  const { x, y, width, height } = selection.bounds;
  const x0 = x - pad;
  const y0 = y - pad;
  const ww = width + pad * 2;
  const hh = height + pad * 2;
  const work = new Float32Array(ww * hh);
  const { mask, width: dw, height: dh } = selection;
  for (let yy = 0; yy < hh; yy++) {
    const sy = y0 + yy;
    if (sy < 0 || sy >= dh) continue;
    const srcRow = sy * dw;
    const dstRow = yy * ww;
    for (let xx = 0; xx < ww; xx++) {
      const sx = x0 + xx;
      if (sx < 0 || sx >= dw) continue;
      work[dstRow + xx] = mask[srcRow + sx] ?? 0;
    }
  }
  blurChannel(work, ww, hh, radius);
  const out = new Uint8Array(mask.length);
  const left = Math.max(0, x0);
  const top = Math.max(0, y0);
  const right = Math.min(dw, x0 + ww);
  const bottom = Math.min(dh, y0 + hh);
  let peak = 0;
  for (let yy = top; yy < bottom; yy++) {
    const srcRow = (yy - y0) * ww - x0;
    const dstRow = yy * dw;
    for (let xx = left; xx < right; xx++) {
      const value = work[srcRow + xx]!;
      peak = Math.max(peak, value);
      out[dstRow + xx] = Math.round(Math.max(0, Math.min(255, value)));
    }
  }
  // 峰值低于半个灰度级时，以最低非零权重保留最强区域，避免羽化变成取消选择。
  if (peak > 0 && peak < 0.5) {
    const cutoff = peak / 2;
    for (let yy = top; yy < bottom; yy++) {
      const srcRow = (yy - y0) * ww - x0;
      const dstRow = yy * dw;
      for (let xx = left; xx < right; xx++) {
        if (work[srcRow + xx]! >= cutoff) out[dstRow + xx] = 1;
      }
    }
  }
  return Selection.fromMask(dw, dh, out);
}

export function featherMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radiusPx: number,
): Uint8Array {
  return featherSelection(Selection.fromMask(width, height, mask), radiusPx).mask;
}

function blurChannel(buf: Float32Array, w: number, h: number, radius: number): void {
  const tmp = new Float32Array(buf.length);
  if (radius < SMALL_RADIUS) {
    const kernel = gaussKernel(radius);
    convH(buf, tmp, w, h, kernel);
    convV(tmp, buf, w, h, kernel);
    return;
  }
  const sizes = boxesForGauss(radius);
  for (const size of sizes) boxPass(buf, tmp, w, h, size);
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
): void {
  const radius = (kernel.length - 1) >> 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = 0; k < kernel.length; k++) {
        acc += (src[row + clampIndex(x + k - radius, w)] ?? 0) * (kernel[k] ?? 0);
      }
      dest[row + x] = acc;
    }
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
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = 0; k < kernel.length; k++) {
        acc += (src[clampIndex(y + k - radius, h) * w + x] ?? 0) * (kernel[k] ?? 0);
      }
      dest[y * w + x] = acc;
    }
  }
}

function boxPass(src: Float32Array, tmp: Float32Array, w: number, h: number, size: number): void {
  const radius = Math.max(0, (size - 1) >> 1);
  boxBlurH(src, tmp, w, h, radius);
  boxBlurV(tmp, src, w, h, radius);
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
  const inv = 1 / (radius * 2 + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[row + clampIndex(k, w)] ?? 0;
    for (let x = 0; x < w; x++) {
      dest[row + x] = acc * inv;
      acc +=
        (src[row + clampIndex(x + radius + 1, w)] ?? 0) -
        (src[row + clampIndex(x - radius, w)] ?? 0);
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
  const inv = 1 / (radius * 2 + 1);
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[clampIndex(k, h) * w + x] ?? 0;
    for (let y = 0; y < h; y++) {
      dest[y * w + x] = acc * inv;
      acc +=
        (src[clampIndex(y + radius + 1, h) * w + x] ?? 0) -
        (src[clampIndex(y - radius, h) * w + x] ?? 0);
    }
  }
}

function clampIndex(i: number, n: number): number {
  if (i < 0) return 0;
  if (i >= n) return n - 1;
  return i;
}
