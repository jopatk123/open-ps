import type { PixelBlock, SoftwareCanvas } from '../surface';

/** CS5 常用 16 种，与 Canvas 2D `globalCompositeOperation` 一一对应。 */
export type BlendMode =
  | 'normal'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type CanvasCompositeOp =
  | 'source-over'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export const BLEND_MODE_GROUPS: readonly (readonly BlendMode[])[] = [
  ['normal'],
  ['darken', 'multiply', 'color-burn'],
  ['lighten', 'screen', 'color-dodge'],
  ['overlay', 'soft-light', 'hard-light'],
  ['difference', 'exclusion'],
  ['hue', 'saturation', 'color', 'luminosity'],
];

const CANVAS_OPS: Record<BlendMode, CanvasCompositeOp> = {
  normal: 'source-over',
  darken: 'darken',
  multiply: 'multiply',
  'color-burn': 'color-burn',
  lighten: 'lighten',
  screen: 'screen',
  'color-dodge': 'color-dodge',
  overlay: 'overlay',
  'soft-light': 'soft-light',
  'hard-light': 'hard-light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

const BLEND_MODE_SET = new Set<string>(Object.keys(CANVAS_OPS));

export function isBlendMode(value: string): value is BlendMode {
  return BLEND_MODE_SET.has(value);
}

export function toCanvasCompositeOp(mode: BlendMode | undefined): CanvasCompositeOp {
  return CANVAS_OPS[mode && isBlendMode(mode) ? mode : 'normal'];
}

export function resolveBlendMode(mode: BlendMode | undefined): BlendMode {
  return mode && isBlendMode(mode) ? mode : 'normal';
}

/** W3C Compositing and Blending Level 1：把源块按混合模式叠到软件画布。 */
export function blendImageData(
  dest: SoftwareCanvas,
  img: PixelBlock,
  dx: number,
  dy: number,
  alpha: number,
  mode: BlendMode = 'normal',
): void {
  const x0 = Math.max(0, Math.floor(dx));
  const y0 = Math.max(0, Math.floor(dy));
  const x1 = Math.min(dest.width, x0 + img.width);
  const y1 = Math.min(dest.height, y0 + img.height);
  const blend = resolveBlendMode(mode);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const si = ((yy - y0) * img.width + (xx - x0)) * 4;
      const di = (yy * dest.width + xx) * 4;
      blendPixel(dest.data, di, img.data, si, alpha, blend);
    }
  }
}

function blendPixel(
  dest: Uint8ClampedArray,
  di: number,
  src: Uint8ClampedArray,
  si: number,
  opacity: number,
  mode: BlendMode,
): void {
  const as = ((src[si + 3] ?? 0) / 255) * opacity;
  if (as <= 0) return;
  const ab = (dest[di + 3] ?? 0) / 255;
  const ao = as + ab * (1 - as);
  if (ao <= 0) return;
  const cs: RGB = [(src[si] ?? 0) / 255, (src[si + 1] ?? 0) / 255, (src[si + 2] ?? 0) / 255];
  const cb: RGB = [(dest[di] ?? 0) / 255, (dest[di + 1] ?? 0) / 255, (dest[di + 2] ?? 0) / 255];
  const b = blendFn(cb, cs, mode);
  const invS = 1 - as;
  const mixB = as * ab;
  const mixS = as * (1 - ab);
  const mixD = invS * ab;
  dest[di] = Math.round(((mixS * cs[0] + mixB * b[0] + mixD * cb[0]) / ao) * 255);
  dest[di + 1] = Math.round(((mixS * cs[1] + mixB * b[1] + mixD * cb[1]) / ao) * 255);
  dest[di + 2] = Math.round(((mixS * cs[2] + mixB * b[2] + mixD * cb[2]) / ao) * 255);
  dest[di + 3] = Math.round(ao * 255);
}

type RGB = [number, number, number];

function blendFn(cb: RGB, cs: RGB, mode: BlendMode): RGB {
  switch (mode) {
    case 'normal':
      return cs;
    case 'multiply':
      return [cb[0] * cs[0], cb[1] * cs[1], cb[2] * cs[2]];
    case 'screen':
      return [
        cb[0] + cs[0] - cb[0] * cs[0],
        cb[1] + cs[1] - cb[1] * cs[1],
        cb[2] + cs[2] - cb[2] * cs[2],
      ];
    case 'darken':
      return [Math.min(cb[0], cs[0]), Math.min(cb[1], cs[1]), Math.min(cb[2], cs[2])];
    case 'lighten':
      return [Math.max(cb[0], cs[0]), Math.max(cb[1], cs[1]), Math.max(cb[2], cs[2])];
    case 'color-dodge':
      return [colorDodge(cb[0], cs[0]), colorDodge(cb[1], cs[1]), colorDodge(cb[2], cs[2])];
    case 'color-burn':
      return [colorBurn(cb[0], cs[0]), colorBurn(cb[1], cs[1]), colorBurn(cb[2], cs[2])];
    case 'hard-light':
      return [hardLight(cb[0], cs[0]), hardLight(cb[1], cs[1]), hardLight(cb[2], cs[2])];
    case 'overlay':
      return [hardLight(cs[0], cb[0]), hardLight(cs[1], cb[1]), hardLight(cs[2], cb[2])];
    case 'soft-light':
      return [softLight(cb[0], cs[0]), softLight(cb[1], cs[1]), softLight(cb[2], cs[2])];
    case 'difference':
      return [Math.abs(cb[0] - cs[0]), Math.abs(cb[1] - cs[1]), Math.abs(cb[2] - cs[2])];
    case 'exclusion':
      return [
        cb[0] + cs[0] - 2 * cb[0] * cs[0],
        cb[1] + cs[1] - 2 * cb[1] * cs[1],
        cb[2] + cs[2] - 2 * cb[2] * cs[2],
      ];
    case 'hue':
      return setLum(setSat(cs, sat(cb)), lum(cb));
    case 'saturation':
      return setLum(setSat(cb, sat(cs)), lum(cb));
    case 'color':
      return setLum(cs, lum(cb));
    case 'luminosity':
      return setLum(cb, lum(cs));
  }
}

function colorDodge(cb: number, cs: number): number {
  if (cb === 0) return 0;
  if (cs === 1) return 1;
  return Math.min(1, cb / (1 - cs));
}

function colorBurn(cb: number, cs: number): number {
  if (cb === 1) return 1;
  if (cs === 0) return 0;
  return 1 - Math.min(1, (1 - cb) / cs);
}

function hardLight(cb: number, cs: number): number {
  return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
}

function softLight(cb: number, cs: number): number {
  if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
  const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb);
  return cb + (2 * cs - 1) * (d - cb);
}

function lum(c: RGB): number {
  return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
}

function sat(c: RGB): number {
  return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
}

function setLum(c: RGB, l: number): RGB {
  const d = l - lum(c);
  return clipColor([c[0] + d, c[1] + d, c[2] + d]);
}

function clipColor(c: RGB): RGB {
  const l = lum(c);
  const n = Math.min(c[0], c[1], c[2]);
  const x = Math.max(c[0], c[1], c[2]);
  let r = c[0];
  let g = c[1];
  let b = c[2];
  if (n < 0 && l !== n) {
    const t = l / (l - n);
    r = l + (r - l) * t;
    g = l + (g - l) * t;
    b = l + (b - l) * t;
  }
  if (x > 1 && x !== l) {
    const t = (1 - l) / (x - l);
    r = l + (r - l) * t;
    g = l + (g - l) * t;
    b = l + (b - l) * t;
  }
  return [r, g, b];
}

function setSat(c: RGB, s: number): RGB {
  const out: RGB = [c[0], c[1], c[2]];
  let minI = 0;
  let maxI = 0;
  if (out[1]! <= out[minI]!) minI = 1;
  if (out[2]! <= out[minI]!) minI = 2;
  if (out[1]! >= out[maxI]!) maxI = 1;
  if (out[2]! >= out[maxI]!) maxI = 2;
  if (minI === maxI) return [0, 0, 0];
  const midI = (3 - minI - maxI) as 0 | 1 | 2;
  if (out[maxI]! > out[minI]!) {
    out[midI] = ((out[midI]! - out[minI]!) * s) / (out[maxI]! - out[minI]!);
    out[maxI] = s;
  } else {
    out[midI] = 0;
    out[maxI] = 0;
  }
  out[minI] = 0;
  return out;
}
