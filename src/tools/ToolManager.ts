import { BrushTool } from './brush/BrushTool';
import { CloneTool } from './clone/CloneTool';
import { CropTool } from './crop/CropTool';
import { EyedropperTool } from './eyedropper/EyedropperTool';
import { FillTool } from './fill/FillTool';
import { MagicWandTool } from './magicWand/MagicWandTool';
import { MarqueeTool } from './marquee/MarqueeTool';
import { MoveTool } from './move/MoveTool';
import { TextTool } from './text/TextTool';
import type { Tool, ToolContext, ToolId, ToolPointerEvent } from './Tool';
import { IdleTool } from './Tool';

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
  readonly #eyedropper: EyedropperTool;
  #active: Tool;
  #pan: { x: number; y: number } | null = null;
  #eye: boolean = false;
  #pointerId: number | null = null;

  constructor() {
    this.#eyedropper = new EyedropperTool();
    this.#tools = new Map<ToolId, Tool>(
      TOOL_IDS.map((id) => {
        if (id === 'marquee') return [id, new MarqueeTool()];
        if (id === 'move') return [id, new MoveTool()];
        if (id === 'brush') return [id, new BrushTool()];
        if (id === 'eyedropper') return [id, this.#eyedropper];
        if (id === 'magicWand') return [id, new MagicWandTool()];
        if (id === 'fill') return [id, new FillTool()];
        if (id === 'crop') return [id, new CropTool()];
        if (id === 'text') return [id, new TextTool()];
        if (id === 'clone') return [id, new CloneTool()];
        return [id, new IdleTool(id)];
      }),
    );
    this.#active = this.#tools.get('move')!;
  }

  get activeId(): ToolId {
    return this.#active.id;
  }

  setActive(id: ToolId, ctx: ToolContext | null): void {
    if (this.#active.id === id) return;
    this.cancel(ctx);
    this.#active = this.#tools.get(id) ?? this.#active;
    if (ctx) this.#active.activate?.(ctx);
  }

  cursor(ctx: ToolContext): string {
    if (this.#pan) return 'grabbing';
    if (this.#eye) return this.#eyedropper.cursor(ctx);
    if (this.#pointerId !== null) return this.#active.cursor(ctx);
    if (ctx.spaceDown) return 'grab';
    if (this.#usingEyedropper(ctx.altDown)) return this.#eyedropper.cursor(ctx);
    return this.#active.cursor(ctx);
  }

  pointerDown(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): boolean {
    if (this.#pointerId !== null) return false;
    if (ctx.spaceDown) {
      this.#pan = { x: e.screen.x, y: e.screen.y };
      this.#pointerId = pointerId;
      return true;
    }
    if (this.#active.busy()) return false;
    if (this.#usingEyedropper(e.alt)) {
      this.#eye = true;
      this.#eyedropper.pointerDown?.(e, ctx);
      this.#pointerId = pointerId;
      return true;
    }
    this.#active.pointerDown?.(e, ctx);
    if (!this.#active.busy()) return false;
    this.#pointerId = pointerId;
    return true;
  }

  pointerMove(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.#pointerId !== pointerId) return;
    if (this.#pan) {
      ctx.panBy(e.screen.x - this.#pan.x, e.screen.y - this.#pan.y);
      this.#pan = { x: e.screen.x, y: e.screen.y };
      return;
    }
    if (this.#eye) {
      this.#eyedropper.pointerMove?.(e, ctx);
      return;
    }
    this.#active.pointerMove?.(e, ctx);
  }

  pointerUp(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): void {
    if (this.#pointerId !== pointerId) return;
    this.#pointerId = null;
    if (this.#pan) {
      this.#pan = null;
      return;
    }
    if (this.#eye) {
      this.#eye = false;
      this.#eyedropper.pointerUp?.(e, ctx);
      return;
    }
    this.#active.pointerUp?.(e, ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    const handled = this.#active.keyDown?.(e, ctx) ?? false;
    if (handled && this.#active instanceof CropTool) this.#endCropGesture();
    return handled;
  }

  cancel(ctx: ToolContext | null): void {
    this.#pointerId = null;
    this.#pan = null;
    if (this.#eye) this.#eyedropper.deactivate();
    this.#eye = false;
    if (ctx) this.#active.deactivate?.(ctx);
  }

  /** 松开空格时立即结束抓手，即使指针仍按下。 */
  releaseHand(): void {
    if (!this.#pan) return;
    this.#pan = null;
    this.#pointerId = null;
  }

  commitMode(ctx: ToolContext): void {
    this.#active.commitSession?.(ctx);
    this.#endCropGesture();
  }

  cancelMode(ctx: ToolContext): void {
    this.#active.cancelSession?.(ctx);
    this.#endCropGesture();
  }

  textTool(): TextTool | undefined {
    const tool = this.#tools.get('text');
    return tool instanceof TextTool ? tool : undefined;
  }

  #endCropGesture(): void {
    this.#pointerId = null;
    this.#pan = null;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    if (this.#pan || this.#eye) return;
    if (this.#pointerId === null && (ctx.spaceDown || this.#usingEyedropper(ctx.altDown))) return;
    this.#active.drawOverlay?.(g, ctx);
  }

  #usingEyedropper(altDown: boolean): boolean {
    if (this.#active.id === 'eyedropper') return true;
    return altDown && (this.#active.id === 'brush' || this.#active.id === 'fill');
  }
}
