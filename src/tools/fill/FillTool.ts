import { bucketCursor } from '../colorCursors';
import { createCoverageEdit } from '../../document/ops/pixelEdit';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { FloodFillJob, layerLocalPoint } from '../floodTarget';

export class FillTool implements Tool {
  readonly id = 'fill' as const;
  readonly #job = new FloodFillJob();

  cursor(): string {
    return bucketCursor;
  }

  busy(): boolean {
    return this.#job.busy;
  }

  deactivate(): void {
    this.#job.cancel();
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const layer = ctx.doc.activeLayer;
    if (!layer || layer.adjustment || layer.locked) return;
    const local = layerLocalPoint(layer, e.doc);
    if (!local) return;
    const selection = ctx.doc.selection;
    if (selection && !selection.contains(e.doc.x, e.doc.y)) return;
    if (!ctx.ensureRasterized(() => this.pointerDown(e, ctx))) return;
    const { opacity } = ctx.options.fill;
    const color = { ...ctx.foreground };
    this.#job.start(ctx, layer, local, ctx.options.fill, (mask, coverageRect, dirty) => {
      const cmd = createCoverageEdit(ctx.doc, {
        coverage: mask,
        color,
        opacity: opacity / 100,
        coverageRect,
        dirty,
        label: ctx.historyLabel('fill'),
      });
      if (cmd) ctx.execute(cmd);
    });
  }
}
