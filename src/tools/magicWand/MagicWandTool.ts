import { selectionCursor } from '../cursors';
import { Selection } from '../../document/Selection';
import { clamp, type Point } from '../../lib/geometry';
import { combineSelection, pointerSelectionMode } from '../selectionMode';
import type { SelectionPreview, Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { FloodFillJob, layerLocalPoint, selectionFromLayerMask } from '../floodTarget';

interface Gesture {
  mode: ReturnType<typeof pointerSelectionMode>;
  start: Point;
  current: Point;
  initial: number;
  tolerance: number;
  released: boolean;
  preview?: SelectionPreview;
  run: () => void;
  dispose: () => void;
}

export class MagicWandTool implements Tool {
  readonly id = 'magicWand' as const;
  readonly #job = new FloodFillJob();
  #gesture: Gesture | null = null;

  cursor(ctx: ToolContext): string {
    return selectionCursor('magicWand', ctx, ctx.options.magicWand.mode, this.#gesture?.mode);
  }

  busy(): boolean {
    return !!this.#gesture;
  }

  deactivate(): void {
    this.#gesture?.dispose();
    this.#gesture = null;
    this.#job.cancel();
  }

  pointerCancel() {
    this.deactivate();
  }

  keyDown(e: KeyboardEvent) {
    if (e.code !== 'Escape' || !this.busy()) return false;
    this.deactivate();
    return true;
  }

  selectionPreview() {
    return this.#gesture?.preview;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    this.deactivate();
    const { doc } = ctx;
    const layer = doc.activeLayer;
    if (!layer) return;
    const opts = ctx.options.magicWand;
    const local = opts.allLayers
      ? { x: Math.floor(e.doc.x) - layer.x, y: Math.floor(e.doc.y) - layer.y }
      : layerLocalPoint(layer, e.doc);
    if (
      !local ||
      (opts.allLayers &&
        (e.doc.x < 0 || e.doc.y < 0 || e.doc.x >= doc.width || e.doc.y >= doc.height))
    )
      return;
    const selection = doc.selection;
    const mode = pointerSelectionMode(e, opts.mode);
    const cancel = () => this.deactivate();
    const off = [
      doc.events.on('pixels', ({ layerId }) => {
        if (opts.allLayers || layerId === layer.id) cancel();
      }),
      doc.events.on('selection', cancel),
      doc.events.on('structure', cancel),
    ];
    const sample = {};
    const gesture: Gesture = {
      mode,
      start: e.screen,
      current: e.screen,
      initial: opts.tolerance,
      tolerance: opts.tolerance,
      released: false,
      dispose: () => {
        off.forEach((stop) => stop());
        ctx.requestOverlay();
      },
      run: () => {
        if (this.#job.busy) return;
        const tolerance = gesture.tolerance;
        this.#job.start(
          ctx,
          layer,
          local,
          { ...opts, tolerance },
          (mask) => {
            // 一次只计算一个容差，跳过等待期间的中间值。
            if (tolerance !== gesture.tolerance) {
              gesture.run();
              return;
            }
            const next = opts.allLayers
              ? Selection.fromMask(doc.width, doc.height, mask)
              : selectionFromLayerMask(doc, layer, mask);
            gesture.preview = { selection: combineSelection(selection, next, mode) };
            if (gesture.released) this.#commit(gesture, ctx, mode);
            else ctx.requestOverlay();
          },
          cancel,
          sample,
        );
      },
    };
    this.#gesture = gesture;
    gesture.run();
  }

  pointerMove(e: ToolPointerEvent) {
    const gesture = this.#gesture;
    if (!gesture || gesture.released) return;
    gesture.current = e.screen;
    const dx = Math.round(e.screen.x - gesture.start.x);
    const value = clamp(gesture.initial + (Math.abs(dx) < 3 ? 0 : dx), 0, 255);
    if (value === gesture.tolerance) return;
    gesture.tolerance = value;

    gesture.run();
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext) {
    this.pointerMove(e);
    const gesture = this.#gesture;
    if (!gesture) return;
    gesture.released = true;
    if (!this.#job.busy && gesture.preview) this.#commit(gesture, ctx, gesture.mode);
  }

  #commit(gesture: Gesture, ctx: ToolContext, mode: Gesture['mode']) {
    if (!gesture.preview) return;
    this.deactivate();
    ctx.setWandTolerance?.(gesture.tolerance);
    ctx.commitSelection(gesture.preview.selection, mode);
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext) {
    const drag = this.#gesture;
    if (!drag) return;
    const { dpr, cssWidth, cssHeight } = ctx.viewport;
    const selected = drag.preview?.selection?.selectedPixels ?? 0;
    const percent = (100 * selected) / (ctx.doc.width * ctx.doc.height);
    const label = `容差 ${drag.tolerance}   ${this.#job.busy ? '计算中…' : `选中 ${percent.toFixed(1)}%`}`;
    const width = 162;
    const x = Math.max(0, Math.min(cssWidth - width, drag.current.x + 12));
    const y = Math.max(0, Math.min(cssHeight - 22, drag.current.y + 14));
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#222d';
    g.fillRect(x, y, width, 22);
    g.fillStyle = '#fff';
    g.font = '12px sans-serif';
    g.fillText(label, x + 7, y + 15);
    g.restore();
  }
}
