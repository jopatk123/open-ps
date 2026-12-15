import type { Layer } from '../../document/Layer';
import { applyLayerMaskToBlock } from '../../document/ops/layerMask';
import { layerRect } from '../../document/ops/floatPixels';
import { readPixels, type PixelBlock } from '../../document/surface';
import type { Rect } from '../../lib/geometry';
import { unionRect } from '../../lib/geometry';

interface CacheEntry {
  surface: Layer['surface'];
  mask: Uint8Array | undefined;
  revision: number;
  local: Rect | null;
}

const cache = new WeakMap<Layer, CacheEntry>();

/** 不透明像素的局部包围盒；全透明时为 null。 */
export function opaquePixelBounds(block: PixelBlock): Rect | null {
  const { data, width, height } = block;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if ((data[(row + x) * 4 + 3] ?? 0) === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function layerContentBounds(layer: Layer, revision: number): Rect | null {
  if (layer.adjustment) return null;
  const local = localContentBounds(layer, revision);
  if (!local) return null;
  return { x: layer.x + local.x, y: layer.y + local.y, width: local.width, height: local.height };
}

export function layersContentBounds(layers: readonly Layer[], revision: number): Rect | null {
  let rect: Rect | null = null;
  for (const layer of layers) {
    const next = layerContentBounds(layer, revision);
    if (next) rect = unionRect(rect, next);
  }
  return rect;
}

export function spriteContentBounds(rect: Rect, pixels: PixelBlock): Rect | null {
  const local = opaquePixelBounds(pixels);
  if (!local) return null;
  return { x: rect.x + local.x, y: rect.y + local.y, width: local.width, height: local.height };
}

function localContentBounds(layer: Layer, revision: number): Rect | null {
  const hit = cache.get(layer);
  if (
    hit &&
    hit.surface === layer.surface &&
    hit.mask === layer.mask &&
    hit.revision === revision
  ) {
    return hit.local;
  }
  const pixels = readPixels(layer.surface, {
    x: 0,
    y: 0,
    width: layer.surface.width,
    height: layer.surface.height,
  });
  applyLayerMaskToBlock(pixels, layer, layerRect(layer));
  const local = opaquePixelBounds(pixels);
  cache.set(layer, { surface: layer.surface, mask: layer.mask, revision, local });
  return local;
}
