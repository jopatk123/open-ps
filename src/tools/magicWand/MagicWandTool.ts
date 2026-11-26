import { combineSelection, pointerSelectionMode } from '../selectionMode';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { FloodFillJob, layerLocalPoint, selectionFromLayerMask } from '../floodTarget';

export class MagicWandTool implements Tool {
  readonly id = 'magicWand' as const;
  readonly #job = new FloodFillJob();

  cursor(): string {
    return 'crosshair';
  }

  busy(): boolean {
    return this.#job.busy;
  }

  deactivate(): void {
    this.#job.cancel();
  }

  /** 单击已启动选区任务，指针中断不应取消 Worker。 */
  pointerCancel(): void {}

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    const local = layerLocalPoint(layer, e.doc);
    if (!local) return;
    const selection = ctx.doc.selection;
    const mode = pointerSelectionMode(e, ctx.options.magicWand.mode);
    this.#job.start(ctx, layer, local, ctx.options.magicWand, (mask) => {
      const next = selectionFromLayerMask(ctx.doc, layer, mask);
      ctx.commitSelection(combineSelection(selection, next, mode), mode);
    });
  }
}
