import { intersectRect, type Rect } from '../../lib/geometry';
import { validateDocumentSize } from '../createDocument';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { ResizeCanvasCommand } from '../history/commands/ResizeCanvasCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import type { Layer } from '../Layer';
import { createSurface, readPixels, writePixels } from '../surface';
import { layerRect } from './floatPixels';

export function normalizeCropRect(rect: Rect, docW: number, docH: number): Rect | null {
  const x0 = Math.max(0, Math.min(docW, Math.round(Math.min(rect.x, rect.x + rect.width))));
  const y0 = Math.max(0, Math.min(docH, Math.round(Math.min(rect.y, rect.y + rect.height))));
  const x1 = Math.max(0, Math.min(docW, Math.round(Math.max(rect.x, rect.x + rect.width))));
  const y1 = Math.max(0, Math.min(docH, Math.round(Math.max(rect.y, rect.y + rect.height))));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < 1 || height < 1) return null;
  return { x: x0, y: y0, width, height };
}

export function cropCommand(doc: Document, rect: Rect, label: string): Command | null {
  const crop = normalizeCropRect(rect, doc.width, doc.height);
  if (!crop || validateDocumentSize(crop.width, crop.height)) return null;
  if (crop.x === 0 && crop.y === 0 && crop.width === doc.width && crop.height === doc.height) {
    return null;
  }
  const parts: Command[] = [];
  for (const layer of doc.layers) {
    const next = cropLayer(layer, crop);
    parts.push(
      new ReplaceSurfaceCommand({
        layerId: layer.id,
        before: snapshotSurface(layer),
        after: { surface: next.surface, x: next.x, y: next.y, text: layer.text },
        label,
      }),
    );
  }
  parts.push(
    new ResizeCanvasCommand({
      before: { width: doc.width, height: doc.height, selection: doc.selection },
      after: { width: crop.width, height: crop.height, selection: null },
      label,
    }),
  );
  return new CompositeCommand(label, parts);
}

function cropLayer(
  layer: Layer,
  crop: Rect,
): { surface: ReturnType<typeof createSurface>; x: number; y: number } {
  const hit = intersectRect(layerRect(layer), crop);
  if (!hit) return { surface: createSurface(1, 1), x: 0, y: 0 };
  const pixels = readPixels(layer.surface, {
    x: hit.x - layer.x,
    y: hit.y - layer.y,
    width: hit.width,
    height: hit.height,
  });
  const surface = createSurface(hit.width, hit.height);
  writePixels(surface, pixels, 0, 0);
  return { surface, x: hit.x - crop.x, y: hit.y - crop.y };
}
