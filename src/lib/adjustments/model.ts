import type { ColorAdjustOp } from './colorAdjust';
import type { Knot, Levels } from './curves';

export const names = {
  brightnessContrast: '亮度/对比度',
  levels: '色阶',
  curves: '曲线',
  vibrance: '自然饱和度',
  hueSaturation: '色相/饱和度',
  colorBalance: '色彩平衡',
  invert: '反相',
};
export type Kind = keyof typeof names;
export type Triple = [number, number, number];
export type Adjustment = (
  | Exclude<ColorAdjustOp, { kind: 'desaturate' | 'hueSaturation' }>
  | {
      kind: 'hueSaturation';
      hue: number;
      saturation: number;
      lightness: number;
      colorize: boolean;
      ranges: Triple[];
    }
  | { kind: 'curves'; channels: Knot[][] }
  | { kind: 'levels'; channels: Levels[] }
  | { kind: 'vibrance'; vibrance: number; saturation: number }
  | { kind: 'colorBalance'; tones: Triple[]; preserve: boolean }
) & { clipped?: boolean };

export function defaults(kind: Kind): Adjustment {
  switch (kind) {
    case 'brightnessContrast':
      return { kind, brightness: 0, contrast: 0 };
    case 'hueSaturation':
      return {
        kind,
        hue: 0,
        saturation: 0,
        lightness: 0,
        colorize: false,
        ranges: Array.from({ length: 6 }, () => [0, 0, 0]),
      };
    case 'colorBalance':
      return { kind, preserve: true, tones: Array.from({ length: 3 }, () => [0, 0, 0]) };
    case 'curves':
      return {
        kind,
        channels: Array.from({ length: 4 }, () => [
          [0, 0],
          [255, 255],
        ]),
      };
    case 'levels':
      return { kind, channels: Array.from({ length: 4 }, () => [0, 1, 255, 0, 255]) };
    case 'vibrance':
      return { kind, vibrance: 0, saturation: 0 };
    case 'invert':
      return { kind };
  }
}

export function validAdjustment(raw: unknown): raw is Adjustment {
  if (!raw || typeof raw !== 'object') return false;
  const a = raw as Adjustment;
  if (a.clipped !== undefined && typeof a.clipped !== 'boolean') return false;
  const num = (v: number, min = -100, max = 100) => Number.isFinite(v) && v >= min && v <= max;
  const byte = (v: number) => Number.isInteger(v) && num(v, 0, 255);
  const list = (v: unknown, n: number) => Array.isArray(v) && v.length === n;
  const triple = (v: Triple, hue = 100) =>
    list(v, 3) && num(v[0], -hue, hue) && num(v[1]) && num(v[2]);
  switch (a.kind) {
    case 'brightnessContrast':
      return num(a.brightness, -150, 150) && num(a.contrast, -50);
    case 'vibrance':
      return num(a.vibrance) && num(a.saturation);
    case 'colorBalance':
      return typeof a.preserve === 'boolean' && list(a.tones, 3) && a.tones.every((t) => triple(t));
    case 'hueSaturation':
      return (
        typeof a.colorize === 'boolean' &&
        triple([a.hue, a.saturation, a.lightness], 180) &&
        list(a.ranges, 6) &&
        a.ranges.every((t) => triple(t, 180))
      );
    case 'levels':
      return (
        list(a.channels, 4) &&
        a.channels.every(
          (c) =>
            list(c, 5) &&
            byte(c[0]) &&
            num(c[1], 0.1, 10) &&
            byte(c[2]) &&
            c[0] < c[2] &&
            byte(c[3]) &&
            byte(c[4]),
        )
      );
    case 'curves':
      return (
        list(a.channels, 4) &&
        a.channels.every(
          (c) =>
            Array.isArray(c) &&
            c.length >= 2 &&
            c.length <= 256 &&
            c.every(
              (p, i) =>
                list(p, 2) &&
                byte(p[0]) &&
                byte(p[1]) &&
                (i === 0 ? p[0] === 0 : p[0] > c[i - 1]![0]),
            ) &&
            c.at(-1)![0] === 255,
        )
      );
    case 'invert':
      return true;
    default:
      return false;
  }
}
