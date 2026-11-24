import {
  clampBrightness,
  clampContrast,
  clampHue,
  clampLightness,
  clampSaturation,
} from './params';

/** Rec.709 亮度权重（与去色一致）。 */
const Y_R = 0.2126;
const Y_G = 0.7152;
const Y_B = 0.0722;

export type ColorAdjustOp =
  | { kind: 'brightnessContrast'; brightness: number; contrast: number }
  | { kind: 'hueSaturation'; hue: number; saturation: number; lightness: number; colorize: boolean }
  | { kind: 'desaturate' }
  | { kind: 'invert' };

function luma(r: number, g: number, b: number): number {
  return Y_R * r + Y_G * g + Y_B * b;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === rn
      ? (gn - bn) / d + (gn < bn ? 6 : 0)
      : max === gn
        ? (bn - rn) / d + 2
        : (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  const h = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
  if (h < 1 / 6) return p + (q - p) * 6 * h;
  if (h < 1 / 2) return q;
  if (h < 2 / 3) return p + (q - p) * (2 / 3 - h) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s <= 0) {
    const g = l * 255;
    return [g, g, g];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hueToRgb(p, q, h + 1 / 3) * 255,
    hueToRgb(p, q, h) * 255,
    hueToRgb(p, q, h - 1 / 3) * 255,
  ];
}

function applyBrightness(c: number, t: number): number {
  if (t >= 0) return c * (1 - t) + t;
  return c * (1 + t);
}

function applyContrast(c: number, factor: number): number {
  return (c - 0.5) * factor + 0.5;
}

function applyLightness(c: number, t: number): number {
  if (t >= 0) return c + (255 - c) * t;
  return c * (1 + t);
}

function copyPixels(
  src: Uint8ClampedArray,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  onProgress?.(1);
  return out;
}

function walkPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  onProgress: ((value: number) => void) | undefined,
  pixel: (out: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number) => void,
): Uint8ClampedArray {
  const expected = width * height * 4;
  if (src.length !== expected) throw new Error('像素缓冲尺寸不匹配');
  const out = new Uint8ClampedArray(expected);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      pixel(out, i, src[i] ?? 0, src[i + 1] ?? 0, src[i + 2] ?? 0, src[i + 3] ?? 0);
    }
    if (onProgress && (y & 15) === 15) onProgress(y / height);
  }
  onProgress?.(1);
  return out;
}

function brightnessContrast(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  brightness: number,
  contrast: number,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  if (brightness === 0 && contrast === 0) return copyPixels(src, onProgress);
  const bt = brightness / 150;
  const cf = contrast >= 0 ? 1 + contrast / 100 : 1 + contrast / 50;
  return walkPixels(src, width, height, onProgress, (out, i, r, g, b, a) => {
    out[i] = applyContrast(applyBrightness(r / 255, bt), cf) * 255;
    out[i + 1] = applyContrast(applyBrightness(g / 255, bt), cf) * 255;
    out[i + 2] = applyContrast(applyBrightness(b / 255, bt), cf) * 255;
    out[i + 3] = a;
  });
}

function hueSaturation(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  hue: number,
  saturation: number,
  lightness: number,
  colorize: boolean,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  if (!colorize && hue === 0 && saturation === 0 && lightness === 0) {
    return copyPixels(src, onProgress);
  }
  const hueShift = hue / 360;
  const satMul = 1 + saturation / 100;
  const lightT = lightness / 100;
  const colorH = ((((hue + 180) % 360) + 360) % 360) / 360;
  const colorS = (saturation + 100) / 200;
  return walkPixels(src, width, height, onProgress, (out, i, r, g, b, a) => {
    let nr: number;
    let ng: number;
    let nb: number;
    if (colorize) {
      const l = luma(r, g, b) / 255;
      [nr, ng, nb] = hslToRgb(colorH, colorS, l);
    } else {
      const [h, s, l] = rgbToHsl(r, g, b);
      const nh = (((h + hueShift) % 1) + 1) % 1;
      const ns = Math.min(1, Math.max(0, s * satMul));
      [nr, ng, nb] = hslToRgb(nh, ns, l);
    }
    out[i] = applyLightness(nr, lightT);
    out[i + 1] = applyLightness(ng, lightT);
    out[i + 2] = applyLightness(nb, lightT);
    out[i + 3] = a;
  });
}

function desaturate(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  return walkPixels(src, width, height, onProgress, (out, i, r, g, b, a) => {
    const y = Math.round(luma(r, g, b));
    out[i] = y;
    out[i + 1] = y;
    out[i + 2] = y;
    out[i + 3] = a;
  });
}

function invert(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  return walkPixels(src, width, height, onProgress, (out, i, r, g, b, a) => {
    out[i] = 255 - r;
    out[i + 1] = 255 - g;
    out[i + 2] = 255 - b;
    out[i + 3] = a;
  });
}

/**
 * 逐像素色彩调整。亮度先抬暗部/压亮部，再绕 0.5 做对比度；
 * 色相/饱和度走 HSL，着色用 Rec.709 明度上色；去色与反相保留 alpha。
 */
export function colorAdjust(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  op: ColorAdjustOp,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  if (op.kind === 'brightnessContrast') {
    return brightnessContrast(
      src,
      w,
      h,
      clampBrightness(op.brightness),
      clampContrast(op.contrast),
      onProgress,
    );
  }
  if (op.kind === 'hueSaturation') {
    return hueSaturation(
      src,
      w,
      h,
      clampHue(op.hue),
      clampSaturation(op.saturation),
      clampLightness(op.lightness),
      !!op.colorize,
      onProgress,
    );
  }
  if (op.kind === 'desaturate') return desaturate(src, w, h, onProgress);
  return invert(src, w, h, onProgress);
}
