import { S } from './strings';
import { isBlendMode } from '../document/ops/blendModes';
import type { BrushOptions } from '../tools/brush/options';
import { TIP_SIDE } from '../tools/brush/tip';

export const dynamics = [
  ['flow', S.brushPanel.flow, 1, 100],
  ['smoothing', S.brushPanel.smoothing, 0, 100],
  ['spacing', S.brushPanel.spacing, 1, 100],
  ['minSize', S.brushPanel.minSize, 1, 100],
  ['roundness', S.brushPanel.roundness, 1, 100],
  ['angle', S.brushPanel.angle, 0, 360],
  ['texture', S.brushPanel.texture, 0, 100],
  ['scatter', S.brushPanel.scatter, 0, 100],
] as const;

export function serializeBrush(b: BrushOptions) {
  return { ...b, tip: b.tip ? btoa(String.fromCharCode(...b.tip)) : undefined };
}

export function restoreBrush(target: BrushOptions, saved: unknown) {
  if (!saved || typeof saved !== 'object') return;
  const values = saved as Record<string, unknown>;
  for (const [key, , min, max] of [
    ...dynamics,
    ['size', S.options.size, 1, 1000],
    ['hardness', S.options.hardness, 0, 100],
    ['opacity', S.options.opacity, 1, 100],
  ] as const) {
    const value = values[key];
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max)
      target[key] = value;
  }
  for (const key of ['pressureSize', 'pressureFlow', 'pencil', 'airbrush'] as const) {
    if (typeof values[key] === 'boolean') target[key] = values[key];
  }
  if (typeof values.mode === 'string' && isBlendMode(values.mode)) target.mode = values.mode;
  if (typeof values.tip === 'string') {
    try {
      const data = atob(values.tip);
      if (data.length === TIP_SIDE ** 2) target.tip = Uint8Array.from(data, (c) => c.charCodeAt(0));
    } catch {
      /* 损坏的笔尖不影响其它偏好。 */
    }
  }
}
