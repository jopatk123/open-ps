import type { Command } from '../history/Command';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { cloneMask } from './layerMask';
import type { Layer } from '../Layer';

/** 丢掉文字元数据，像素保留。 */
export function rasterizeCommand(layer: Layer, label: string): Command | null {
  if (!layer.text || layer.locked) return null;
  return new ReplaceSurfaceCommand({
    layerId: layer.id,
    before: snapshotSurface(layer),
    after: { surface: layer.surface, x: layer.x, y: layer.y, mask: cloneMask(layer.mask) },
    label,
  });
}
