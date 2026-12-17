import { transformPath } from '../history/commands/workPathCommand';
import { intersectRect, type Rect } from '../../lib/geometry';
import { validateDocumentSize } from '../createDocument';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { ResizeCanvasCommand } from '../history/commands/ResizeCanvasCommand';
import {
  ReplaceSurfaceCommand,
  snapshotSurface,
  type SurfaceSnapshot,
} from '../history/commands/ReplaceSurfaceCommand';
import { SetSelectionCommand } from '../history/commands/SetSelectionCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import type { Layer } from '../Layer';
import { AdjustmentSurface, createSurface, readPixels, writePixels } from '../surface';
import { layerRect } from './floatPixels';
import { remappedMask } from './layerMask';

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
  const parts: Command[] = [];
  for (const layer of doc.layers) {
    const bounds = layerRect(layer);
    const hit = intersectRect(bounds, crop);
    if (hit?.width === bounds.width && hit.height === bounds.height) {
      if (crop.x !== 0 || crop.y !== 0) {
        const before = snapshotLayerProps(layer);
        parts.push(
          new SetLayerPropsCommand({
            layerId: layer.id,
            before,
            after: { ...before, x: layer.x - crop.x, y: layer.y - crop.y },
            label,
          }),
        );
      }
      continue;
    }
    const next = cropLayer(layer, crop, hit);
    parts.push(
      new ReplaceSurfaceCommand({
        layerId: layer.id,
        before: snapshotSurface(layer),
        after: next,
        label,
      }),
    );
  }
  if (parts.length === 0 && crop.width === doc.width && crop.height === doc.height) {
    return doc.selection
      ? new SetSelectionCommand({ before: doc.selection, after: null, label })
      : null;
  }
  if (doc.workPath)
    parts.push(transformPath(doc.workPath, ({ x, y }) => ({ x: x - crop.x, y: y - crop.y })));
  parts.push(
    new ResizeCanvasCommand({
      before: { width: doc.width, height: doc.height, selection: doc.selection },
      after: { width: crop.width, height: crop.height, selection: null },
      label,
    }),
  );
  return new CompositeCommand(label, parts);
}

function cropLayer(layer: Layer, crop: Rect, hit: Rect | null): SurfaceSnapshot {
  if (!hit) {
    return {
      surface: layer.adjustment ? new AdjustmentSurface(1, 1) : createSurface(1, 1),
      x: 0,
      y: 0,
      mask: layer.mask ? new Uint8Array(1) : undefined,
    };
  }
  if (layer.adjustment)
    return {
      surface: new AdjustmentSurface(hit.width, hit.height),
      x: hit.x - crop.x,
      y: hit.y - crop.y,
      mask: remappedMask(layer, hit),
    };
  const pixels = readPixels(layer.surface, {
    x: hit.x - layer.x,
    y: hit.y - layer.y,
    width: hit.width,
    height: hit.height,
  });
  const surface = createSurface(hit.width, hit.height);
  writePixels(surface, pixels, 0, 0);
  return {
    surface,
    x: hit.x - crop.x,
    y: hit.y - crop.y,
    mask: remappedMask(layer, hit),
  };
}
