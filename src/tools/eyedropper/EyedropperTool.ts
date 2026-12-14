import { eyedropperCursor } from '../colorCursors';
import { rgbToHex } from '../../lib/color';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';

export class EyedropperTool implements Tool {
  readonly id = 'eyedropper' as const;
  #down = false;

  cursor(_ctx: ToolContext): string {
    return eyedropperCursor;
  }

  busy(): boolean {
    return this.#down;
  }

  deactivate(): void {
    this.#down = false;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    this.#down = true;
    pick(e, ctx);
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.#down) return;
    pick(e, ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.#down) pick(e, ctx);
    this.#down = false;
  }
}

function pick(e: ToolPointerEvent, ctx: ToolContext): void {
  const color = ctx.sampleColor(e.doc.x, e.doc.y);
  if (!color) return;
  ctx.setForeground(rgbToHex(color));
}
