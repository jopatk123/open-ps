import { CompositeCommand } from '../../document/history/Command';
import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../../document/history/commands/SetLayerPropsCommand';
import { SetSelectionCommand } from '../../document/history/commands/SetSelectionCommand';
import type { Layer } from '../../document/Layer';
import {
  cloneBlock,
  eraseSprite,
  extractSelectionSprite,
  moveUnionRect,
  punchSelection,
  restoreRect,
  stampSprite,
} from '../../document/ops/floatPixels';
import type { Selection } from '../../document/Selection';
import { readPixels, writePixels, type PixelBlock } from '../../document/surface';
import type { Point, Rect } from '../../lib/geometry';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';

type Drag =
  | { kind: 'layer'; startX: number; startY: number; origin: Point }
  | {
      kind: 'pixels';
      layer: Layer;
      selection: Selection;
      sprite: { rect: Rect; pixels: PixelBlock };
      original: PixelBlock;
      origin: Point;
      dx: number;
      dy: number;
    };

export class MoveTool implements Tool {
  readonly id = 'move' as const;
  #drag: Drag | null = null;

  cursor(): string {
    return 'default';
  }

  busy(): boolean {
    return this.#drag !== null;
  }

  deactivate(ctx: ToolContext): void {
    this.#cancelPixels(ctx);
    this.#drag = null;
    ctx.setLivePaint(null);
    ctx.requestRender();
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    if (ctx.doc.selection) {
      this.#beginPixels(e.doc, ctx, layer);
      return;
    }
    this.#drag = { kind: 'layer', startX: layer.x, startY: layer.y, origin: { ...e.doc } };
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    if (!drag) return;
    const dx = Math.round(e.doc.x - drag.origin.x);
    const dy = Math.round(e.doc.y - drag.origin.y);
    if (drag.kind === 'layer') {
      const layer = ctx.doc.activeLayer;
      if (!layer) return;
      layer.x = drag.startX + dx;
      layer.y = drag.startY + dy;
      ctx.doc.notifyStructure();
      ctx.requestRender();
      return;
    }
    drag.dx = dx;
    drag.dy = dy;
    publishFloat(drag, ctx);
  }

  pointerUp(_e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag) return;
    if (drag.kind === 'layer') commitLayer(drag, ctx);
    else commitPixels(drag, ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    const step = e.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (e.code === 'ArrowLeft') dx = -step;
    else if (e.code === 'ArrowRight') dx = step;
    else if (e.code === 'ArrowUp') dy = -step;
    else if (e.code === 'ArrowDown') dy = step;
    else return false;
    nudge(ctx, dx, dy);
    return true;
  }

  #beginPixels(origin: Point, ctx: ToolContext, layer: Layer): void {
    const selection = ctx.doc.selection;
    if (!selection) return;
    const sprite = extractSelectionSprite(layer, selection);
    if (!sprite) return;
    const original = cloneBlock(
      readPixels(layer.surface, {
        x: sprite.rect.x - layer.x,
        y: sprite.rect.y - layer.y,
        width: sprite.rect.width,
        height: sprite.rect.height,
      }),
    );
    punchSelection(layer, selection);
    ctx.doc.notifyPixels(layer.id, sprite.rect);
    this.#drag = { kind: 'pixels', layer, selection, sprite, original, origin, dx: 0, dy: 0 };
    publishFloat(this.#drag, ctx);
  }

  #cancelPixels(ctx: ToolContext): void {
    const drag = this.#drag;
    if (!drag || drag.kind !== 'pixels') return;
    restoreRect(drag.layer, drag.sprite.rect, drag.original);
    ctx.doc.notifyPixels(drag.layer.id, drag.sprite.rect);
  }
}

function publishFloat(drag: Extract<Drag, { kind: 'pixels' }>, ctx: ToolContext): void {
  ctx.setLivePaint({
    type: 'pixels',
    layerId: drag.layer.id,
    rect: {
      x: drag.sprite.rect.x + drag.dx,
      y: drag.sprite.rect.y + drag.dy,
      width: drag.sprite.rect.width,
      height: drag.sprite.rect.height,
    },
    pixels: drag.sprite.pixels,
  });
  ctx.requestRender();
}

function commitLayer(drag: Extract<Drag, { kind: 'layer' }>, ctx: ToolContext): void {
  const layer = ctx.doc.activeLayer;
  if (!layer || (layer.x === drag.startX && layer.y === drag.startY)) return;
  const after = snapshotLayerProps(layer);
  ctx.commit(
    new SetLayerPropsCommand({
      layerId: layer.id,
      before: { ...after, x: drag.startX, y: drag.startY },
      after,
      label: ctx.historyLabel('moveLayer'),
    }),
  );
}

function commitPixels(drag: Extract<Drag, { kind: 'pixels' }>, ctx: ToolContext): void {
  ctx.setLivePaint(null);
  const { layer, sprite, original, dx, dy, selection } = drag;
  restoreRect(layer, sprite.rect, original);
  if (dx === 0 && dy === 0) {
    ctx.doc.notifyPixels(layer.id, sprite.rect);
    ctx.requestRender();
    return;
  }
  const dest = { ...sprite.rect, x: sprite.rect.x + dx, y: sprite.rect.y + dy };
  const union = moveUnionRect(layer, sprite.rect, dest);
  if (!union) {
    ctx.doc.notifyPixels(layer.id, sprite.rect);
    ctx.requestRender();
    return;
  }
  const local = {
    x: union.x - layer.x,
    y: union.y - layer.y,
    width: union.width,
    height: union.height,
  };
  const before = cloneBlock(readPixels(layer.surface, local));
  const after = cloneBlock(before);
  eraseSprite(after, union, sprite.pixels, sprite.rect);
  stampSprite(after, union, sprite.pixels, dest);
  writePixels(layer.surface, after, local.x, local.y);
  ctx.execute(
    new CompositeCommand(ctx.historyLabel('movePixels'), [
      new PixelPatchCommand({
        layerId: layer.id,
        rect: union,
        before,
        after,
        label: ctx.historyLabel('movePixels'),
      }),
      new SetSelectionCommand({
        before: selection,
        after: selection.translate(dx, dy),
        label: ctx.historyLabel('movePixels'),
      }),
    ]),
  );
}

function nudge(ctx: ToolContext, dx: number, dy: number): void {
  const layer = ctx.doc.activeLayer;
  if (!layer || (dx === 0 && dy === 0)) return;
  if (ctx.doc.selection) {
    const tool = new MoveTool();
    const down = pointer(0, 0);
    tool.pointerDown(down, ctx);
    if (!tool.busy()) return;
    tool.pointerMove(pointer(dx, dy), ctx);
    tool.pointerUp(pointer(dx, dy), ctx);
    return;
  }
  const before = snapshotLayerProps(layer);
  layer.x += dx;
  layer.y += dy;
  ctx.commit(
    new SetLayerPropsCommand({
      layerId: layer.id,
      before,
      after: snapshotLayerProps(layer),
      label: ctx.historyLabel('moveLayer'),
    }),
  );
}

function pointer(x: number, y: number): ToolPointerEvent {
  return {
    doc: { x, y },
    screen: { x, y },
    pressure: 0.5,
    buttons: 1,
    shift: false,
    alt: false,
    ctrl: false,
    coalesced: [],
  };
}
