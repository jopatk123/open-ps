import type { Document } from '../../document/Document';
import type { Layer } from '../../document/Layer';
import { isEffectivelyVisible } from '../../document/ops/layerGroups';
import { readPixels } from '../../document/surface';
import type { Point } from '../../lib/geometry';

/** 在画布范围内从上到下命中第一个在该点有非零 Alpha 的可见层。 */
export function hitTestLayer(doc: Document, point: Point): Layer | null {
  return layersAt(doc, point).next().value ?? null;
}
export function* layersAt(doc: Document, point: Point): Generator<Layer, void> {
  if (point.x < 0 || point.y < 0 || point.x >= doc.width || point.y >= doc.height) return;
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i]!;
    if (layer.adjustment || !isEffectivelyVisible(layer, doc.groups) || layer.opacity <= 0)
      continue;
    const x = Math.floor(point.x - layer.x);
    const y = Math.floor(point.y - layer.y);
    if (x < 0 || y < 0 || x >= layer.surface.width || y >= layer.surface.height) continue;
    const alpha = readPixels(layer.surface, { x, y, width: 1, height: 1 }).data[3] ?? 0;
    const masked = layer.mask
      ? Math.round((alpha * (layer.mask[y * layer.surface.width + x] ?? 0)) / 255)
      : alpha;
    if (masked > 0) yield layer;
  }
}
