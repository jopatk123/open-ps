import { validateDocumentSize } from '../../lib/limits';
import { isValidResolution, type LengthUnit } from '../../lib/units';
import type { NewDocumentBackground } from '../../app/stores/workspace';

export const presets = [
  [1920, 1080],
  [1280, 720],
  [2560, 1440],
  [3840, 2160],
  [1080, 1920],
  [1080, 1080],
  [800, 600],
] as const;

export interface CanvasSettings {
  /** 保留换算前的亚像素精度，重开 A4 时仍显示 210 × 297 毫米。 */
  width: number;
  height: number;
  resolution: number;
  unit: LengthUnit;
  background: NewDocumentBackground;
}

const key = 'open-ps.new.recent';
export function recentSettings(): CanvasSettings[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(
        (item) =>
          item &&
          !validateDocumentSize(item.width, item.height) &&
          isValidResolution(item.resolution) &&
          ['px', 'cm', 'mm'].includes(item.unit) &&
          ['white', 'transparent', 'foreground'].includes(item.background),
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function rememberSettings(settings: CanvasSettings) {
  const others = recentSettings().filter(
    (item) =>
      Math.round(item.width) !== Math.round(settings.width) ||
      Math.round(item.height) !== Math.round(settings.height) ||
      item.resolution !== settings.resolution,
  );
  try {
    localStorage.setItem(key, JSON.stringify([settings, ...others].slice(0, 5)));
  } catch {
    // 禁用本地存储不影响建档。
  }
}
