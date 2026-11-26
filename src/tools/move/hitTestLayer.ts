import type { Document } from '../../document/Document';
import type { Layer } from '../../document/Layer';
import { readPixels } from '../../document/surface';
import type { Point } from '../../lib/geometry';

/** 从上到下命中第一个在该点有不透明像素的可见层；隐藏、零不透明度和完全透明可点穿。 */
export function hitTestLayer(doc: Document, point: Point): Layer | null {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i]!;
    if (!layer.visible || layer.opacity <= 0) continue;
    const x = Math.floor(point.x - layer.x);
    const y = Math.floor(point.y - layer.y);
    if (x < 0 || y < 0 || x >= layer.surface.width || y >= layer.surface.height) continue;
    const alpha = readPixels(layer.surface, { x, y, width: 1, height: 1 }).data[3] ?? 0;
    if (alpha > 0) return layer;
  }
  return null;
}
