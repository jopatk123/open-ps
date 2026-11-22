import type { RGBA } from '../../lib/color';
import { intersectRect, type Rect } from '../../lib/geometry';
import type { Document } from '../Document';
import { PixelPatchCommand, type PixelBlock } from '../history/commands/PixelPatchCommand';
import type { Layer } from '../Layer';
import { readPixels } from '../surface';
import type { Selection } from '../Selection';

function cloneBlock(block: PixelBlock): PixelBlock {
  return { data: new Uint8ClampedArray(block.data), width: block.width, height: block.height };
}

function samePixels(a: PixelBlock, b: PixelBlock): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const n = a.data.length;
  for (let i = 0; i < n; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

function targetRect(layer: Layer, selection: Selection | null): Rect | null {
  const layerRect = {
    x: layer.x,
    y: layer.y,
    width: layer.surface.width,
    height: layer.surface.height,
  };
  if (!selection) return layerRect;
  return intersectRect(selection.bounds, layerRect);
}

function paintMasked(
  layer: Layer,
  selection: Selection | null,
  rect: Rect,
  paint: (data: Uint8ClampedArray, i: number) => void,
): PixelBlock {
  const local = {
    x: rect.x - layer.x,
    y: rect.y - layer.y,
    width: rect.width,
    height: rect.height,
  };
  const after = cloneBlock(readPixels(layer.surface, local));
  const { data, width } = after;
  for (let y = 0; y < rect.height; y++) {
    const docY = rect.y + y;
    for (let x = 0; x < rect.width; x++) {
      const docX = rect.x + x;
      if (selection && !selection.contains(docX, docY)) continue;
      paint(data, (y * width + x) * 4);
    }
  }
  return after;
}

/** 按选区（或整层）改像素；无变化则返回 null。rect 为文档坐标。 */
export function createPixelEdit(
  doc: Document,
  opts: {
    selection: Selection | null;
    label: string;
    paint: (data: Uint8ClampedArray, i: number) => void;
  },
): PixelPatchCommand | null {
  const layer = doc.activeLayer;
  if (!layer) return null;
  const rect = targetRect(layer, opts.selection);
  if (!rect) return null;
  const local = {
    x: rect.x - layer.x,
    y: rect.y - layer.y,
    width: rect.width,
    height: rect.height,
  };
  const before = cloneBlock(readPixels(layer.surface, local));
  const after = paintMasked(layer, opts.selection, rect, opts.paint);
  if (samePixels(before, after)) return null;
  return new PixelPatchCommand({
    layerId: layer.id,
    rect,
    before,
    after,
    label: opts.label,
    text: layer.text ? { ...layer.text } : undefined,
  });
}

export function fillColorPaint(color: RGBA): (data: Uint8ClampedArray, i: number) => void {
  return (data, i) => {
    data[i] = color.r;
    data[i + 1] = color.g;
    data[i + 2] = color.b;
    data[i + 3] = color.a;
  };
}

export function clearPaint(data: Uint8ClampedArray, i: number): void {
  data[i] = 0;
  data[i + 1] = 0;
  data[i + 2] = 0;
  data[i + 3] = 0;
}
