import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import { layerRect } from '../document/ops/floatPixels';
import { Selection } from '../document/Selection';
import { readPixels } from '../document/surface';
import { runFloodFill } from '../filters/client';
import type { Point } from '../lib/geometry';

export function layerLocalPoint(layer: Layer, doc: Point): Point | null {
  const x = Math.floor(doc.x - layer.x);
  const y = Math.floor(doc.y - layer.y);
  if (x < 0 || y < 0 || x >= layer.surface.width || y >= layer.surface.height) return null;
  return { x, y };
}

export function floodFillLayer(
  layer: Layer,
  local: Point,
  opts: { tolerance: number; contiguous: boolean },
): Uint8Array | Promise<Uint8Array> {
  const pixels = readPixels(layer.surface, {
    x: 0,
    y: 0,
    width: layer.surface.width,
    height: layer.surface.height,
  });
  return runFloodFill({
    data: pixels.data,
    width: pixels.width,
    height: pixels.height,
    x: local.x,
    y: local.y,
    tolerance: opts.tolerance,
    contiguous: opts.contiguous,
  });
}

export function selectionFromLayerMask(doc: Document, layer: Layer, mask: Uint8Array): Selection {
  const out = new Uint8Array(doc.width * doc.height);
  const lw = layer.surface.width;
  const lh = layer.surface.height;
  const hit = layerRect(layer);
  const x0 = Math.max(0, hit.x);
  const y0 = Math.max(0, hit.y);
  const x1 = Math.min(doc.width, hit.x + lw);
  const y1 = Math.min(doc.height, hit.y + lh);
  for (let y = y0; y < y1; y++) {
    const ly = y - layer.y;
    const docRow = y * doc.width;
    const layerRow = ly * lw;
    for (let x = x0; x < x1; x++) {
      if (mask[layerRow + (x - layer.x)]) out[docRow + x] = 255;
    }
  }
  return Selection.fromMask(doc.width, doc.height, out);
}
