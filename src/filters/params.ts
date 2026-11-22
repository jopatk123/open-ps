export const GAUSSIAN_RADIUS = { min: 0.1, max: 250, default: 1 } as const;
export const SHARPEN_AMOUNT = { min: 1, max: 500, default: 50 } as const;
export const SHARPEN_RADIUS = { min: 0.1, max: 10, default: 1 } as const;

export function clampRadius(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
}

export function clampAmount(value: number): number {
  if (!Number.isFinite(value)) return SHARPEN_AMOUNT.min;
  return Math.round(Math.min(SHARPEN_AMOUNT.max, Math.max(SHARPEN_AMOUNT.min, value)));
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
  if (r < 2) return Math.max(1, Math.ceil(r * 3));
  return Math.ceil(r * 3);
}
