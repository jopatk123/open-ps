import type { RGBA } from '../../lib/color';
import { intersectRect, type Rect } from '../../lib/geometry';
import type { Document } from '../Document';
import { PixelPatchCommand } from '../history/commands/PixelPatchCommand';
import type { Layer } from '../Layer';
import { readPixels, type PixelBlock } from '../surface';
import type { Selection } from '../Selection';
import { blendCoverage } from './blendCoverage';
import { layerRect } from './floatPixels';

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
  const bounds = layerRect(layer);
  if (!selection) return bounds;
  return intersectRect(selection.bounds, bounds);
}

function paintMasked(
  before: PixelBlock,
  selection: Selection | null,
  rect: Rect,
  paint: (data: Uint8ClampedArray, i: number) => void,
): PixelBlock {
  const after = cloneBlock(before);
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
  const before = readPixels(layer.surface, local);
  const after = paintMasked(before, opts.selection, rect, opts.paint);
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

/** 用图层局部 mask（0/255）按不透明度把前景色混入当前图层。 */
export function createCoverageEdit(
  doc: Document,
  opts: {
    coverage: Uint8Array;
    color: RGBA;
    opacity: number;
    selection: Selection | null;
    label: string;
  },
): PixelPatchCommand | null {
  const layer = doc.activeLayer;
  if (!layer) return null;
  const lw = layer.surface.width;
  const lh = layer.surface.height;
  if (opts.coverage.length !== lw * lh) return null;
  const rect = coverageDirtyRect(layer, opts.coverage, opts.selection);
  if (!rect) return null;
  const local = {
    x: rect.x - layer.x,
    y: rect.y - layer.y,
    width: rect.width,
    height: rect.height,
  };
  const before = readPixels(layer.surface, local);
  const after = cloneBlock(before);
  blendCoverage(
    after,
    rect,
    opts.coverage,
    { x: layer.x, y: layer.y, width: lw, height: lh },
    opts.color,
    opts.opacity,
  );
  if (opts.selection) {
    const { data, width } = after;
    for (let y = 0; y < rect.height; y++) {
      for (let x = 0; x < rect.width; x++) {
        if (opts.selection.contains(rect.x + x, rect.y + y)) continue;
        const i = (y * width + x) * 4;
        data[i] = before.data[i]!;
        data[i + 1] = before.data[i + 1]!;
        data[i + 2] = before.data[i + 2]!;
        data[i + 3] = before.data[i + 3]!;
      }
    }
  }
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

function coverageDirtyRect(
  layer: Layer,
  coverage: Uint8Array,
  selection: Selection | null,
): Rect | null {
  const lw = layer.surface.width;
  const lh = layer.surface.height;
  let minX = lw;
  let minY = lh;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < lh; y++) {
    const row = y * lw;
    for (let x = 0; x < lw; x++) {
      if (!coverage[row + x]) continue;
      const docX = layer.x + x;
      const docY = layer.y + y;
      if (selection && !selection.contains(docX, docY)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return {
    x: layer.x + minX,
    y: layer.y + minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}
