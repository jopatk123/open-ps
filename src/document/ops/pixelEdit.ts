import type { RGBA } from '../../lib/color';
import { intersectRect, type Rect } from '../../lib/geometry';
import type { Document } from '../Document';
import { PixelPatchCommand } from '../history/commands/PixelPatchCommand';
import type { Layer } from '../Layer';
import { readPixels, type PixelBlock } from '../surface';
import type { Selection } from '../Selection';
import { blendCoverage } from './blendCoverage';
import { layerRect } from './floatPixels';
import { fadePixelAlpha, srcOverColor } from './pixelMix';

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
  paint: (data: Uint8ClampedArray, i: number, t: number) => void,
): PixelBlock {
  const after = cloneBlock(before);
  const { data, width } = after;
  for (let y = 0; y < rect.height; y++) {
    const docY = rect.y + y;
    for (let x = 0; x < rect.width; x++) {
      const docX = rect.x + x;
      const t = selection ? selection.valueAt(docX, docY) / 255 : 1;
      if (t <= 0) continue;
      paint(data, (y * width + x) * 4, t);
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
    paint: (data: Uint8ClampedArray, i: number, t: number) => void;
  },
): PixelPatchCommand | null {
  const layer = doc.activeLayer;
  if (!layer || layer.adjustment || layer.locked) return null;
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

export function fillColorPaint(
  color: RGBA,
): (data: Uint8ClampedArray, i: number, t?: number) => void {
  return (data, i, t = 1) => srcOverColor(data, i, color, t);
}

export function clearPaint(data: Uint8ClampedArray, i: number, t = 1): void {
  fadePixelAlpha(data, i, 1 - t);
}

/** 用局部覆盖度（0–255）按不透明度把拾色器颜色混入当前图层。 */
export function createCoverageEdit(
  doc: Document,
  opts: {
    coverage: Uint8Array;
    color: RGBA;
    opacity: number;
    coverageRect: Rect;
    dirty: Rect;
    label: string;
  },
): PixelPatchCommand | null {
  const layer = doc.activeLayer;
  if (!layer || layer.adjustment || layer.locked) return null;
  const { coverage, coverageRect } = opts;
  if (coverage.length !== coverageRect.width * coverageRect.height) return null;
  const rect = intersectRect(opts.dirty, layerRect(layer));
  if (!rect) return null;
  const local = {
    x: rect.x - layer.x,
    y: rect.y - layer.y,
    width: rect.width,
    height: rect.height,
  };
  const before = readPixels(layer.surface, local);
  const after = cloneBlock(before);
  blendCoverage(after, rect, coverage, coverageRect, opts.color, opts.opacity);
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
