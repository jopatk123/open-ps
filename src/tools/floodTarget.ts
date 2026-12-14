import type { FloodResult } from '../filters/floodFill';
import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import { layerRect } from '../document/ops/floatPixels';
import { applyLayerMaskToBlock } from '../document/ops/layerMask';
import { Selection } from '../document/Selection';
import { readPixels } from '../document/surface';
import { runFloodFill } from '../filters/client';
import { intersectRect, type Point, type Rect } from '../lib/geometry';
import type { ToolContext, ToolOptionsSnapshot } from './Tool';

export function layerLocalPoint(layer: Layer, doc: Point): Point | null {
  const x = Math.floor(doc.x - layer.x);
  const y = Math.floor(doc.y - layer.y);
  if (x < 0 || y < 0 || x >= layer.surface.width || y >= layer.surface.height) return null;
  return { x, y };
}

type FloodOptions = ToolOptionsSnapshot['fill'] | ToolOptionsSnapshot['magicWand'];

function floodFillLayer(
  ctx: ToolContext,
  layer: Layer,
  local: Point,
  opts: FloodOptions,
  signal: AbortSignal,
) {
  const fill = 'allLayers' in opts ? opts : null;
  const selection = fill ? ctx.doc.selection : null;
  let rect: Rect | null = layerRect(layer);
  if (selection) rect = intersectRect(rect, selection.bounds);
  if (rect && fill?.allLayers)
    rect = intersectRect(rect, { x: 0, y: 0, width: ctx.doc.width, height: ctx.doc.height });
  if (!rect) return null;
  const { x, y, width, height } = rect;
  const pixels = fill?.allLayers
    ? readPixels(ctx.composite(), rect)
    : readPixels(layer.surface, { x: x - layer.x, y: y - layer.y, width, height });
  if (!fill?.allLayers) applyLayerMaskToBlock(pixels, layer, rect);
  let clip: Uint8Array<ArrayBuffer> | undefined;
  if (selection && !selection.isRectangular) {
    clip = new Uint8Array(width * height);
    for (let row = 0; row < height; row++) {
      const start = (y + row) * selection.width + x;
      clip.set(selection.mask.subarray(start, start + width), row * width);
    }
  }
  const result = runFloodFill(
    {
      data: pixels.data,
      width,
      height,
      x: local.x + layer.x - x,
      y: local.y + layer.y - y,
      tolerance: opts.tolerance,
      contiguous: opts.contiguous,
      selection: clip,
      antiAlias: fill?.antiAlias,
      expand: fill?.expand,
    },
    signal,
  );
  return { rect, result };
}

/** Worker 结果只对发起时的图层和选区有效。 */
export class FloodFillJob {
  #cancel: (() => void) | null = null;

  get busy(): boolean {
    return this.#cancel !== null;
  }

  cancel(): void {
    this.#cancel?.();
  }

  start(
    ctx: ToolContext,
    layer: Layer,
    local: Point,
    opts: FloodOptions,
    apply: (mask: Uint8Array, coverageRect: Rect, dirty: Rect) => void,
  ): void {
    if (this.busy) return;
    const controller = new AbortController();
    try {
      const job = floodFillLayer(ctx, layer, local, opts, controller.signal);
      if (!job) return;
      const { rect, result } = job;
      const commit = ({ mask, bounds }: FloodResult) => {
        if (bounds) apply(mask, rect, { ...bounds, x: bounds.x + rect.x, y: bounds.y + rect.y });
      };
      if (!(result instanceof Promise)) {
        commit(result);
        return;
      }
      const events = ctx.doc.events;
      const stop = () => {
        this.#cancel = null;
        offPixels();
        offSelection();
        offStructure();
      };
      const cancel = () => {
        stop();
        controller.abort();
      };
      const offPixels = events.on('pixels', ({ layerId }) => {
        if (layerId === layer.id || ('allLayers' in opts && opts.allLayers)) cancel();
      });
      const offSelection = events.on('selection', cancel);
      const offStructure = events.on('structure', cancel);
      this.#cancel = cancel;
      void result
        .then((region) => {
          if (controller.signal.aborted) return;
          stop();
          if (ctx.doc.activeLayer === layer) commit(region);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (this.#cancel === cancel) stop();
          ctx.reportFloodFillError();
        });
    } catch {
      ctx.reportFloodFillError();
    }
  }
}

export function selectionFromLayerMask(doc: Document, layer: Layer, mask: Uint8Array): Selection {
  const lw = layer.surface.width;
  const lh = layer.surface.height;
  const hit = layerRect(layer);
  if (hit.x === 0 && hit.y === 0 && lw === doc.width && lh === doc.height) {
    return Selection.fromMask(doc.width, doc.height, mask);
  }
  const out = new Uint8Array(doc.width * doc.height);
  const x0 = Math.max(0, hit.x);
  const y0 = Math.max(0, hit.y);
  const x1 = Math.min(doc.width, hit.x + lw);
  const y1 = Math.min(doc.height, hit.y + lh);
  if (x1 <= x0 || y1 <= y0) return Selection.empty(doc.width, doc.height);
  for (let y = y0; y < y1; y++) {
    const ly = y - layer.y;
    const start = ly * lw + x0 - layer.x;
    out.set(mask.subarray(start, start + x1 - x0), y * doc.width + x0);
  }
  return Selection.fromMask(doc.width, doc.height, out);
}
