import type { Tool, ToolContext, ToolId, ToolPointerEvent } from './Tool';
import { IdleTool } from './Tool';
import { MarqueeTool } from './marquee/MarqueeTool';

const TOOL_IDS: readonly ToolId[] = [
  'move',
  'marquee',
  'magicWand',
  'crop',
  'brush',
  'eyedropper',
  'pen',
  'clone',
  'fill',
  'text',
];

export class ToolManager {
  readonly #tools: Map<ToolId, Tool>;
  #active: Tool;
  #pan: { x: number; y: number } | null = null;
  #pointerId: number | null = null;
  #ignoreUntilUp = false;

  constructor() {
    this.#tools = new Map(
      TOOL_IDS.map((id) => [id, id === 'marquee' ? new MarqueeTool() : new IdleTool(id)]),
    );
    this.#active = this.#tools.get('move')!;
  }

  get activeId(): ToolId {
    return this.#active.id;
  }

  busy(): boolean {
    return this.#pan !== null || this.#active.busy();
  }

  setActive(id: ToolId, ctx: ToolContext | null): void {
    if (this.#active.id === id) return;
    if (ctx) this.#active.deactivate?.(ctx);
    this.#active = this.#tools.get(id) ?? this.#active;
    if (ctx) this.#active.activate?.(ctx);
  }

  cursor(ctx: ToolContext): string {
    if (this.#pan) return 'grabbing';
    if (ctx.spaceDown) return 'grab';
    return this.#active.cursor(ctx);
  }

  pointerDown(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): boolean {
    if (ctx.spaceDown && !this.#active.busy()) {
      this.#pan = { x: e.screen.x, y: e.screen.y };
      this.#pointerId = pointerId;
      ctx.requestRender();
      return true;
    }
    this.#pointerId = pointerId;
    this.#active.pointerDown?.(e, ctx);
    return this.busy();
  }

  pointerMove(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.#ignoreUntilUp) return;
    if (this.#pointerId !== pointerId) return;
    if (this.#pan) {
      ctx.panBy(e.screen.x - this.#pan.x, e.screen.y - this.#pan.y);
      this.#pan = { x: e.screen.x, y: e.screen.y };
      return;
    }
    this.#active.pointerMove?.(e, ctx);
  }

  pointerUp(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.#ignoreUntilUp) {
      this.#ignoreUntilUp = false;
      this.#pointerId = null;
      this.#pan = null;
      ctx.requestRender();
      return;
    }
    if (this.#pointerId !== pointerId) return;
    this.#pointerId = null;
    if (this.#pan) {
      this.#pan = null;
      ctx.requestRender();
      return;
    }
    this.#active.pointerUp?.(e, ctx);
  }

  cancel(ctx: ToolContext): void {
    this.#pointerId = null;
    this.#pan = null;
    this.#ignoreUntilUp = false;
    this.#active.deactivate?.(ctx);
  }

  /** 松开空格时立即结束抓手，即使指针仍按下。 */
  releaseHand(ctx: ToolContext | null): void {
    if (!this.#pan) return;
    this.#pan = null;
    this.#ignoreUntilUp = this.#pointerId !== null;
    ctx?.requestRender();
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    this.#active.drawOverlay?.(g, ctx);
  }
}
