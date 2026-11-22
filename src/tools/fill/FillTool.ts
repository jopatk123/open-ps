import { createCoverageEdit } from '../../document/ops/pixelEdit';
import type { RGBA } from '../../lib/color';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { floodFillLayer, layerLocalPoint } from '../floodTarget';

export class FillTool implements Tool {
  readonly id = 'fill' as const;
  #seq = 0;
  #busy = false;

  cursor(): string {
    return 'crosshair';
  }

  busy(): boolean {
    return this.#busy;
  }

  deactivate(): void {
    this.#seq += 1;
    this.#busy = false;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    const local = layerLocalPoint(layer, e.doc);
    if (!local) return;
    const selection = ctx.doc.selection;
    if (selection && !selection.contains(e.doc.x, e.doc.y)) return;
    const seq = ++this.#seq;
    this.#busy = true;
    const { tolerance, contiguous, opacity } = ctx.options.fill;
    const color = { ...ctx.foreground };
    const result = floodFillLayer(layer, local, { tolerance, contiguous });
    if (result instanceof Uint8Array) {
      this.#commit(ctx, layer, result, color, opacity, seq);
      return;
    }
    void result.then(
      (mask) => this.#commit(ctx, layer, mask, color, opacity, seq),
      () => {
        if (this.#seq === seq) this.#busy = false;
      },
    );
  }

  #commit(
    ctx: ToolContext,
    layer: NonNullable<ToolContext['doc']['activeLayer']>,
    mask: Uint8Array,
    color: RGBA,
    opacity: number,
    seq: number,
  ): void {
    if (this.#seq !== seq) return;
    this.#busy = false;
    if (ctx.doc.activeLayer?.id !== layer.id) return;
    const cmd = createCoverageEdit(ctx.doc, {
      coverage: mask,
      color,
      opacity: opacity / 100,
      selection: ctx.doc.selection,
      label: ctx.historyLabel('fill'),
    });
    if (cmd) ctx.execute(cmd);
  }
}
