import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import { layerRect } from '../document/ops/floatPixels';
import { applyLayerMaskToBlock } from '../document/ops/layerMask';
import { Selection } from '../document/Selection';
import { readPixels } from '../document/surface';
import { runFloodFill } from '../filters/client';
import type { Point } from '../lib/geometry';
import type { ToolContext } from './Tool';

export function layerLocalPoint(layer: Layer, doc: Point): Point | null {
  const x = Math.floor(doc.x - layer.x);
  const y = Math.floor(doc.y - layer.y);
  if (x < 0 || y < 0 || x >= layer.surface.width || y >= layer.surface.height) return null;
  return { x, y };
}

function floodFillLayer(
  layer: Layer,
  local: Point,
  opts: { tolerance: number; contiguous: boolean },
  signal: AbortSignal,
): Uint8Array | Promise<Uint8Array> {
  const pixels = readPixels(layer.surface, {
    x: 0,
    y: 0,
    width: layer.surface.width,
    height: layer.surface.height,
  });
  applyLayerMaskToBlock(pixels, layer, layerRect(layer));
  return runFloodFill(
    {
      data: pixels.data,
      width: pixels.width,
      height: pixels.height,
      x: local.x,
      y: local.y,
      tolerance: opts.tolerance,
      contiguous: opts.contiguous,
    },
    signal,
  );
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
    opts: { tolerance: number; contiguous: boolean },
    apply: (mask: Uint8Array) => void,
  ): void {
    if (this.busy) return;
    const controller = new AbortController();
    try {
      const result = floodFillLayer(layer, local, opts, controller.signal);
      if (result instanceof Uint8Array) {
        apply(result);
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
        if (layerId === layer.id) cancel();
      });
      const offSelection = events.on('selection', cancel);
      const offStructure = events.on('structure', cancel);
      this.#cancel = cancel;
      void result
        .then((mask) => {
          if (controller.signal.aborted) return;
          stop();
          if (ctx.doc.activeLayer === layer) apply(mask);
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
