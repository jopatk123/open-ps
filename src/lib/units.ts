/** 文档分辨率（像素/英寸）与物理长度换算。 */
export const DEFAULT_RESOLUTION = 72;
export const MIN_RESOLUTION = 1;
export const MAX_RESOLUTION = 9999;

export type LengthUnit = 'px' | 'cm' | 'mm';

const MM_PER_INCH = 25.4;
const MM_PER_UNIT: Record<Exclude<LengthUnit, 'px'>, number> = { cm: 10, mm: 1 };

/** A4 纸的纵向尺寸（毫米）。 */
export const A4_MM = { width: 210, height: 297 } as const;

export function isValidResolution(value: number | null | undefined): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_RESOLUTION &&
    value <= MAX_RESOLUTION
  );
}

/** 保留 3 位小数，避免换算误差在工程文件中累积。 */
export function normalizeResolution(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function pxToLength(px: number, unit: LengthUnit, resolution: number): number {
  if (unit === 'px') return px;
  return ((px / resolution) * MM_PER_INCH) / MM_PER_UNIT[unit];
}

export function lengthToPx(value: number, unit: LengthUnit, resolution: number): number {
  if (unit === 'px') return value;
  return ((value * MM_PER_UNIT[unit]) / MM_PER_INCH) * resolution;
}

/** 保留足以区分单个像素的显示精度。 */
export function displayPhysicalLength(px: number, unit: 'cm' | 'mm', resolution: number): number {
  return Number(pxToLength(px, unit, resolution).toFixed(4));
}

/** 长边与图像长边同向的 A4 尺寸（英寸）。 */
export function a4Inches(landscape: boolean): { width: number; height: number } {
  const short = A4_MM.width / MM_PER_INCH;
  const long = A4_MM.height / MM_PER_INCH;
  return landscape ? { width: long, height: short } : { width: short, height: long };
}

/**
 * 按分辨率换算 A4 像素尺寸（未取整），方向跟随原图。
 * keepAspect 为真时把原图等比放进 A4，否则精确铺满 A4。
 */
export function a4PixelSize(
  srcWidth: number,
  srcHeight: number,
  resolution: number,
  keepAspect: boolean,
): { width: number; height: number } {
  const page = a4Inches(srcWidth > srcHeight);
  const pageW = page.width * resolution;
  const pageH = page.height * resolution;
  if (!keepAspect) return { width: pageW, height: pageH };
  const scale = Math.min(pageW / srcWidth, pageH / srcHeight);
  return { width: Math.max(1, srcWidth * scale), height: Math.max(1, srcHeight * scale) };
}

/** 像素不变时，让图像恰好放进 A4 所需的分辨率。 */
export function a4FitResolution(srcWidth: number, srcHeight: number): number {
  const page = a4Inches(srcWidth > srcHeight);
  return normalizeResolution(
    Math.max(MIN_RESOLUTION, srcWidth / page.width, srcHeight / page.height),
  );
}

/** 1 英寸 = 0.0254 米，用于 PNG pHYs（像素/米）。 */
export function resolutionToPixelsPerMeter(resolution: number): number {
  return Math.round(resolution / 0.0254);
}

export function pixelsPerMeterToResolution(ppm: number): number {
  return normalizeResolution(ppm * 0.0254);
}
