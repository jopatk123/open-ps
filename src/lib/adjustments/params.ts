export const GAUSSIAN_RADIUS = { min: 0.1, max: 250, default: 1 } as const;
export const SHARPEN_AMOUNT = { min: 1, max: 500, default: 50 } as const;
export const SHARPEN_RADIUS = { min: 0.1, max: 10, default: 1 } as const;
export const BRIGHTNESS = { min: -150, max: 150, default: 0 } as const;
export const CONTRAST = { min: -50, max: 100, default: 0 } as const;
export const HUE = { min: -180, max: 180, default: 0 } as const;
export const SATURATION = { min: -100, max: 100, default: 0 } as const;
export const LIGHTNESS = { min: -100, max: 100, default: 0 } as const;

export function clampRadius(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
}

export function clampAmount(value: number): number {
  if (!Number.isFinite(value)) return SHARPEN_AMOUNT.min;
  return Math.round(Math.min(SHARPEN_AMOUNT.max, Math.max(SHARPEN_AMOUNT.min, value)));
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0 < min ? min : 0 > max ? max : 0;
  return Math.round(Math.min(max, Math.max(min, value)));
}

export function clampBrightness(value: number): number {
  return clampInt(value, BRIGHTNESS.min, BRIGHTNESS.max);
}

export function clampContrast(value: number): number {
  return clampInt(value, CONTRAST.min, CONTRAST.max);
}

export function clampHue(value: number): number {
  return clampInt(value, HUE.min, HUE.max);
}

export function clampSaturation(value: number): number {
  return clampInt(value, SATURATION.min, SATURATION.max);
}

export function clampLightness(value: number): number {
  return clampInt(value, LIGHTNESS.min, LIGHTNESS.max);
}

export function clampGaussianRadius(value: number): number {
  return clampRadius(value, GAUSSIAN_RADIUS.min, GAUSSIAN_RADIUS.max);
}

export function clampSharpenRadius(value: number): number {
  return clampRadius(value, SHARPEN_RADIUS.min, SHARPEN_RADIUS.max);
}

/** 三次盒式 / 可分离高斯核需要的额外取样半径。 */
export function blurPadding(radius: number): number {
  const r = Math.max(0, radius);
  if (r === 0) return 0;
  if (r < 2) return Math.max(1, Math.ceil(r * 3));
  return Math.ceil(r * 3);
}
