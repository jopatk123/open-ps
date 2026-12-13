export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface RGBA extends RGB {
  /** 0..255 */
  a: number;
}

export const RGBA_WHITE: RGBA = { r: 255, g: 255, b: 255, a: 255 };
export const RGBA_TRANSPARENT: RGBA = { r: 0, g: 0, b: 0, a: 0 };

export function hexToRgba(hex: string, a = 255): RGBA {
  return { ...hexToRgb(hex), a };
}

export function rgbaToCss(color: RGBA): string {
  return `rgba(${color.r},${color.g},${color.b},${color.a / 255})`;
}

export interface HSB {
  /** 0..360 */
  h: number;
  /** 0..100 */
  s: number;
  /** 0..100 */
  b: number;
}

/**
 * 解析 `#RGB` / `#RRGGBB`（`#` 可省略，大小写不限），返回规范化的 `#rrggbb`；无效输入返回 null。
 */
export function normalizeHex(input: string): string | null {
  const raw = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const [r, g, b] = raw.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return `#${raw}`.toLowerCase();
  }
  return null;
}

/** 拾色器还接受从 CSS 复制的整数 RGB。 */
export function parsePickerColor(input: string): string | null {
  const match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(input.trim());
  if (!match) return normalizeHex(input);
  const r = Number(match[1]),
    g = Number(match[2]),
    b = Number(match[3]);
  return Math.max(r, g, b) <= 255 ? rgbToHex({ r, g, b }) : null;
}

export function hexToRgb(hex: string): RGB {
  const n = normalizeHex(hex);
  if (n === null) throw new Error(`Invalid hex color: ${hex}`);
  const v = parseInt(n.slice(1), 16);
  return { r: (v >> 16) & 0xff, g: (v >> 8) & 0xff, b: v & 0xff };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const c = (x: number) =>
    Math.max(0, Math.min(255, Math.round(x)))
      .toString(16)
      .padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function hsbToRgb({ h, s, b }: HSB): RGB {
  const ss = clamp01(s / 100);
  const vv = clamp01(b / 100);
  const hh = (((h % 360) + 360) % 360) / 60;
  const c = vv * ss;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = vv - c;
  const table: Array<[number, number, number]> = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [rr, gg, bb] = table[Math.min(5, Math.floor(hh))] ?? [c, 0, 0];
  return {
    r: Math.round((rr + m) * 255),
    g: Math.round((gg + m) * 255),
    b: Math.round((bb + m) * 255),
  };
}

function clamp01(n: number): number {
  if (n <= 0) return 0;
  if (n >= 1) return 1;
  return n;
}

export function rgbToHsb({ r, g, b }: RGB): HSB {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s: s * 100, b: max * 100 };
}

/** 色相为 h、饱和度与明度均为 100% 的纯色，用于拾色器方块底色。 */
export function hueToHex(h: number): string {
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((hh % 2) - 1);
  const table: Array<[number, number, number]> = [
    [1, x, 0],
    [x, 1, 0],
    [0, 1, x],
    [0, x, 1],
    [x, 0, 1],
    [1, 0, x],
  ];
  const [r, g, b] = table[Math.floor(hh) % 6] ?? [1, 0, 0];
  return rgbToHex({ r: r * 255, g: g * 255, b: b * 255 });
}
