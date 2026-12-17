import { preciseCursor } from './cursors';
import { isGroupFocused } from '../document/groupSession';
import { isEditingMask } from '../document/maskSession';
import { BrushTool } from './brush/BrushTool';
import { CloneTool } from './clone/CloneTool';
import { CropTool } from './crop/CropTool';
import { EyedropperTool } from './eyedropper/EyedropperTool';
import { FillTool } from './fill/FillTool';
import { LassoTool } from './lasso/LassoTool';
import { MagicWandTool } from './magicWand/MagicWandTool';
import { MarqueeTool } from './marquee/MarqueeTool';
import { MoveTool, type MoveDrag } from './move/MoveTool';
import { PenTool } from './pen/PenTool';
import { TextTool } from './text/TextTool';
import { FreeTransformMode } from './transform/FreeTransformMode';
import type { Tool, ToolContext, ToolId, ToolPointerEvent } from './Tool';
import { IdleTool } from './Tool';

const TOOL_IDS: readonly ToolId[] = [
  'move',
  'marquee',
  'lasso',
  'magicWand',
  'crop',
  'brush',
  'eraser',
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
  #transform: FreeTransformMode | null = null;
  #pan: { x: number; y: number } | null = null;
  #eye: boolean = false;
  #pointerId: number | null = null;

  constructor() {
    this.#eyedropper = new EyedropperTool();
    this.#tools = new Map<ToolId, Tool>(
      TOOL_IDS.map((id) => {
        if (id === 'marquee') return [id, new MarqueeTool()];
        if (id === 'move') return [id, new MoveTool()];
        if (id === 'brush' || id === 'eraser') return [id, new BrushTool(id)];
        if (id === 'eyedropper') return [id, this.#eyedropper];
        if (id === 'lasso') return [id, new LassoTool()];
        if (id === 'magicWand') return [id, new MagicWandTool()];
        if (id === 'fill') return [id, new FillTool()];
        if (id === 'crop') return [id, new CropTool()];
        if (id === 'text') return [id, new TextTool()];
        if (id === 'clone') return [id, new CloneTool()];
        if (id === 'pen') return [id, new PenTool()];
        return [id, new IdleTool(id)];
      }),
    );
    this.#active = this.#tools.get('move')!;
  }

  get activeId(): ToolId {
    return this.#active.id;
  }

  get transformMode() {
    return this.#transform;
  }

  get transforming(): boolean {
    return this.#transform !== null;
  }

  setActive(id: ToolId, ctx: ToolContext | null): void {
    if (this.#active.id === id) return;
    if (this.#transform && ctx) {
      this.commitMode(ctx);
      if (this.#transform) return;
    }
    if (ctx && this.#active instanceof TextTool && this.#active.editing()) {
      this.#active.commit(ctx);
      if (this.#active.editing()) return;
    }
    this.#dropPointer();
    if (ctx) this.#active.deactivate?.(ctx);
    this.#active = this.#tools.get(id) ?? this.#active;
    if (ctx) this.#active.activate?.(ctx);
  }

  prepareTransform(ctx: ToolContext): boolean {
    if (this.#transform) return false;
    const text = this.textTool();
    if (text?.editing()) {
      text.commit(ctx);
      if (text.editing()) return false;
    }
    this.#dropPointer();
    this.#active.deactivate?.(ctx);
    return true;
  }

  beginTransform(ctx: ToolContext): boolean {
    if (this.#transform) return true;
    const mode = FreeTransformMode.start(ctx);
    if (!mode) return false;
    this.#transform = mode;
    ctx.setToolSession(true);
    ctx.requestOverlay();
    ctx.requestRender();
    return true;
  }

  cancelStaleTransform(ctx: ToolContext): void {
    if (this.#transform && !this.#transform.isCurrent(ctx.doc)) this.cancelMode(ctx);
  }

  cursor(ctx: ToolContext): string {
    if (this.#pan) return 'grabbing';
    if (this.#transform) {
      if (ctx.spaceDown) return 'grab';
      return this.#transform.cursor(ctx);
    }
    if (this.#pointerId === null && ctx.spaceDown) return 'grab';
    if (isGroupFocused(ctx.doc) && this.#active.id !== 'move') return 'not-allowed';
    if (this.#eye || (this.#pointerId === null && this.#usingEyedropper(ctx.altDown)))
      return ctx.precise ? preciseCursor : this.#eyedropper.cursor(ctx);
    if (this.#paintBlocked(ctx)) return 'not-allowed';
    const id = this.#active.id;
    if (!ctx.precise || ctx.adjustingBrush || id === 'move' || id === 'text')
      return this.#active.cursor(ctx);
    // 精确模式仍保留移动选区和裁剪框的方向提示。
    if (id === 'crop' || id === 'marquee') {
      const current = this.#active.cursor(ctx);
      if (current === 'move' || current.endsWith('-resize')) return current;
    }
    return preciseCursor;
  }

  #paintBlocked(ctx: ToolContext) {
    const id = this.#active.id;
    if (id === 'clone' && ctx.altDown) return false;
    if (id !== 'brush' && id !== 'eraser' && id !== 'clone' && id !== 'fill') return false;
    const layer = ctx.doc.activeLayer;
    return (
      !layer ||
      layer.locked ||
      !!(layer.adjustment && !((id === 'brush' || id === 'eraser') && isEditingMask(ctx.doc)))
    );
  }

  pointerDown(pointerId: number, e: ToolPointerEvent, ctx: ToolContext): boolean {
    if (this.#pointerId !== null) return false;
    if (ctx.spaceDown) {
      this.#pan = { x: e.screen.x, y: e.screen.y };
      this.#pointerId = pointerId;
      return true;
    }
    if (this.#transform) {
      this.#transform.pointerDown(e, ctx);
      if (!this.#transform.busy()) return false;
      this.#pointerId = pointerId;
      return true;
    }
    if (this.#active.busy() && !(this.#active instanceof MagicWandTool)) return false;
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
    if (this.#transform) {
      this.#transform.pointerMove(e, ctx);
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
    if (this.#transform) {
      this.#transform.pointerUp(e, ctx);
      return;
    }
    this.#active.pointerUp?.(e, ctx);
  }

  moveDrag(pointerId: number, ctx: ToolContext): MoveDrag | null {
    if (this.#pointerId !== pointerId || this.#pan || this.#eye || this.#transform) return null;
    return this.#active instanceof MoveTool ? this.#active.currentDrag(ctx) : null;
  }

  pointerCancel(pointerId: number, ctx: ToolContext | null): void {
    if (this.#pointerId !== pointerId) return;
    const tool = this.#pan || this.#eye ? null : (this.#transform ?? this.#active);
    this.#dropPointer();
    if (ctx) tool?.pointerCancel?.(ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    const enter = e.code === 'Enter' || e.code === 'NumpadEnter';
    if (enter && (e.altKey || e.ctrlKey || e.metaKey)) {
      if (this.#transform || (this.#active.id !== 'pen' && this.#active.id !== 'text')) {
        return false;
      }
    }
    if (this.#transform) {
      const handled = this.#transform.keyDown(e, ctx);
      if (this.#transform.closed) this.#transform = null;
      if (handled) this.#dropPointer();
      return handled;
    }
    const handled = this.#active.keyDown?.(e, ctx) ?? false;
    if (handled && (this.#active instanceof CropTool || e.code === 'Escape')) this.#dropPointer();
    return handled;
  }

  cancel(ctx: ToolContext | null): void {
    this.#dropPointer();
    if (this.#transform && ctx) this.#transform.cancel(ctx);
    this.#transform = null;
    if (ctx) this.#active.deactivate?.(ctx);
  }

  /** 松开空格时立即结束抓手，即使指针仍按下。 */
  releaseHand(): void {
    if (!this.#pan) return;
    this.#pan = null;
    this.#pointerId = null;
  }

  commitMode(ctx: ToolContext): void {
    if (this.#transform) {
      this.#transform.commit(ctx);
      if (this.#transform.closed) this.#transform = null;
      this.#dropPointer();
      return;
    }
    this.#active.commitSession?.(ctx);
    this.#dropPointer();
  }

  cancelMode(ctx: ToolContext): void {
    if (this.#transform) {
      this.#transform.cancel(ctx);
      this.#transform = null;
      this.#dropPointer();
      return;
    }
    this.#active.cancelSession?.(ctx);
    this.#dropPointer();
  }

  textTool(): TextTool | undefined {
    const tool = this.#tools.get('text');
    return tool instanceof TextTool ? tool : undefined;
  }

  penTool(): PenTool | undefined {
    const tool = this.#tools.get('pen');
    return tool instanceof PenTool ? tool : undefined;
  }

  #dropPointer(): void {
    this.#pointerId = null;
    this.#pan = null;
    if (this.#eye) this.#eyedropper.deactivate();
    this.#eye = false;
  }

  selectionPreview() {
    return this.#active.selectionPreview?.();
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    if (this.#pan || this.#eye) return;
    if (this.#transform) {
      this.#transform.drawOverlay(g, ctx);
      return;
    }
    if (this.#pointerId === null && (ctx.spaceDown || this.#usingEyedropper(ctx.altDown))) return;
    if (
      (this.#active instanceof BrushTool || this.#active instanceof CloneTool) &&
      (isGroupFocused(ctx.doc) || this.#paintBlocked(ctx) || (ctx.precise && !ctx.adjustingBrush))
    )
      return;
    this.#active.drawOverlay?.(g, ctx);
  }

  #usingEyedropper(altDown: boolean): boolean {
    if (this.#active.id === 'eyedropper') return true;
    return altDown && (this.#active.id === 'brush' || this.#active.id === 'fill');
  }
}
