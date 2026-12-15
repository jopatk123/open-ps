import { colorAdjust, rgbToHsl, hslToRgb, applyLightness, luma } from './colorAdjust';
import { curveTable, levelsTable } from './curves';
import type { Adjustment } from './model';

type Table = Uint8ClampedArray;
export function tables(a: Adjustment): Table[] | null {
  switch (a.kind) {
    case 'levels':
    case 'curves': {
      const [master, ...rgb] =
        a.kind === 'levels' ? a.channels.map(levelsTable) : a.channels.map(curveTable);
      return rgb.map((channel) => channel.map((x) => master![x]!));
    }
    case 'brightnessContrast':
    case 'invert': {
      const ramp = Uint8ClampedArray.from({ length: 1024 }, (_, i) => (i % 4 === 3 ? 255 : i >> 2));
      const result = colorAdjust(ramp, 256, 1, a);
      const t = result.filter((_, i) => i % 4 === 0);
      return [t, t, t];
    }
    default:
      return null;
  }
}

const unit = (x: number) => Math.max(0, Math.min(1, x));
export function neutral(a: Adjustment) {
  switch (a.kind) {
    case 'brightnessContrast':
      return !a.brightness && !a.contrast;
    case 'hueSaturation':
      return (
        !a.colorize &&
        !a.hue &&
        !a.saturation &&
        !a.lightness &&
        !a.ranges.some((t) => t.some(Boolean))
      );
    case 'colorBalance':
      return !a.tones.some((t) => t.some(Boolean));
    case 'vibrance':
      return !a.vibrance && !a.saturation;
    case 'curves':
      return a.channels.every((c) => c.every(([x, y]) => x === y));
    case 'levels':
      return a.channels.every((c) => c.join() === '0,1,255,0,255');
    case 'invert':
      return false;
  }
}

// 每次参数更新只编译一次，分块合成时复用。
export function compileAdjustment(a: Adjustment) {
  const lut = tables(a);
  if (lut)
    return (src: Table) => {
      const out = src.slice();
      applyTables(out, lut);
      return out;
    };
  if (a.kind === 'hueSaturation' && (a.colorize || !a.ranges.some((t) => t.some(Boolean))))
    return (src: Table) => colorAdjust(src, src.length / 4, 1, a);
  return (src: Table) => {
    const out = src.slice();
    for (let i = 0; i < src.length; i += 4) {
      if (!src[i + 3]) continue;
      const r = src[i]!,
        g = src[i + 1]!,
        b = src[i + 2]!;
      if (a.kind === 'colorBalance') {
        const y = luma(r, g, b),
          f = y / 255;
        const shadows = (1 - f) ** 2,
          mid = 2 * f * (1 - f),
          high = f * f;
        for (let j = 0; j < 3; j++)
          out[i + j] =
            src[i + j]! +
            shadows * a.tones[0]![j]! +
            mid * a.tones[1]![j]! +
            high * a.tones[2]![j]!;
        if (a.preserve) {
          const correction = y - luma(out[i]!, out[i + 1]!, out[i + 2]!);
          for (let j = 0; j < 3; j++) out[i + j] = out[i + j]! + correction;
        }
        continue;
      }
      const [h, s, l] = rgbToHsl(r, g, b);
      let hue = h,
        sat = s,
        light = 0;
      if (a.kind === 'vibrance') {
        const skin = unit(1 - Math.abs(h * 360 - 28) / 35);
        const boost = (a.vibrance / 100) * (1 - s) * (1 - 0.65 * skin);
        sat = unit(s * (1 + boost) * (1 + a.saturation / 100));
      } else if (a.kind === 'hueSaturation') {
        // 以六种原色/间色为中心，两侧平滑衔接，红色跨过 0°。
        const sector = h * 6,
          k = Math.floor(sector) % 6;
        const t = unit((sector - Math.floor(sector) - 0.25) * 2);
        const weight = t * t * (3 - 2 * t);
        const range = (j: number) =>
          s === 0 ? 0 : a.ranges[k]![j]! * (1 - weight) + a.ranges[(k + 1) % 6]![j]! * weight;
        hue = (((h + (a.hue + range(0)) / 360) % 1) + 1) % 1;
        sat = unit(s * (1 + (a.saturation + range(1)) / 100));
        light = Math.max(-1, Math.min(1, (a.lightness + range(2)) / 100));
      }
      const rgb = hslToRgb(hue, sat, l);
      for (let j = 0; j < 3; j++) out[i + j] = applyLightness(rgb[j]!, light);
    }
    return out;
  };
}

export function applyTables(data: Table, lut: Table[]) {
  const [r, g, b] = lut;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    data[i] = r![data[i]!]!;
    data[i + 1] = g![data[i + 1]!]!;
    data[i + 2] = b![data[i + 2]!]!;
  }
}
