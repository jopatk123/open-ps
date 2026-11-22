import { expandRect, intersectRect, type Rect } from '../lib/geometry';
import type { Layer } from '../document/Layer';
import { layerRect } from '../document/ops/floatPixels';
import type { Selection } from '../document/Selection';
import type { PixelBlock } from '../document/surface';
import { blurPadding } from './params';

export function filterTargetRect(layer: Layer, selection: Selection | null): Rect | null {
  const bounds = layerRect(layer);
  if (!selection) return bounds;
  return intersectRect(selection.bounds, bounds);
}

export function filterReadRect(target: Rect, layer: Layer, radius: number): Rect | null {
  return intersectRect(expandRect(target, blurPadding(radius)), layerRect(layer));
}

export function localRect(docRect: Rect, layer: Layer): Rect {
  return {
    x: docRect.x - layer.x,
    y: docRect.y - layer.y,
    width: docRect.width,
    height: docRect.height,
  };
}

function samePixels(a: PixelBlock, b: PixelBlock): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const n = a.data.length;
  for (let i = 0; i < n; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/** 从带边距的滤镜结果取出 writeRect，并按选区把未选中像素还原。 */
export function mixFilterPatch(
  original: PixelBlock,
  filtered: PixelBlock,
  readRect: Rect,
  writeRect: Rect,
  selection: Selection | null,
): PixelBlock | null {
  if (original.width !== filtered.width || original.height !== filtered.height) return null;
  if (original.width !== readRect.width || original.height !== readRect.height) return null;
  const after: PixelBlock = {
    data: new Uint8ClampedArray(writeRect.width * writeRect.height * 4),
    width: writeRect.width,
    height: writeRect.height,
  };
  const ox = writeRect.x - readRect.x;
  const oy = writeRect.y - readRect.y;
  for (let y = 0; y < writeRect.height; y++) {
    const srcY = oy + y;
    for (let x = 0; x < writeRect.width; x++) {
      const srcX = ox + x;
      const si = (srcY * readRect.width + srcX) * 4;
      const di = (y * writeRect.width + x) * 4;
      const docX = writeRect.x + x;
      const docY = writeRect.y + y;
      const useFiltered = !selection || selection.contains(docX, docY);
      const src = useFiltered ? filtered.data : original.data;
      after.data[di] = src[si] ?? 0;
      after.data[di + 1] = src[si + 1] ?? 0;
      after.data[di + 2] = src[si + 2] ?? 0;
      after.data[di + 3] = src[si + 3] ?? 0;
    }
  }
  const before: PixelBlock = {
    data: new Uint8ClampedArray(after.data.length),
    width: writeRect.width,
    height: writeRect.height,
  };
  for (let y = 0; y < writeRect.height; y++) {
    const srcY = oy + y;
    for (let x = 0; x < writeRect.width; x++) {
      const si = (srcY * readRect.width + ox + x) * 4;
      const di = (y * writeRect.width + x) * 4;
      before.data[di] = original.data[si] ?? 0;
      before.data[di + 1] = original.data[si + 1] ?? 0;
      before.data[di + 2] = original.data[si + 2] ?? 0;
      before.data[di + 3] = original.data[si + 3] ?? 0;
    }
  }
  if (samePixels(before, after)) return null;
  return after;
}
