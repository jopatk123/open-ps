import { combineSelection, pointerSelectionMode } from '../selectionMode';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { floodFillLayer, layerLocalPoint, selectionFromLayerMask } from '../floodTarget';

export class MagicWandTool implements Tool {
  readonly id = 'magicWand' as const;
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
    const mode = pointerSelectionMode(e, ctx.options.magicWand.mode);
    const seq = ++this.#seq;
    this.#busy = true;
    const result = floodFillLayer(layer, local, ctx.options.magicWand);
    if (result instanceof Uint8Array) {
      this.#commit(ctx, layer, result, mode, seq);
      return;
    }
    void result.then(
      (mask) => this.#commit(ctx, layer, mask, mode, seq),
      () => {
        if (this.#seq === seq) this.#busy = false;
      },
    );
  }

  #commit(
    ctx: ToolContext,
    layer: NonNullable<ToolContext['doc']['activeLayer']>,
    mask: Uint8Array,
    mode: 'replace' | 'add' | 'subtract' | 'intersect',
    seq: number,
  ): void {
    if (this.#seq !== seq) return;
    this.#busy = false;
    if (ctx.doc.activeLayer?.id !== layer.id) return;
    const next = selectionFromLayerMask(ctx.doc, layer, mask);
    ctx.commitSelection(combineSelection(ctx.doc.selection, next, mode), mode);
  }
}
