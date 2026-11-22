import { Selection, type SelectionMode } from '../../document/Selection';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';

const MIN_DRAG = 1;

type Drag =
  | {
      kind: 'create';
      origin: Point;
      current: Point;
      mode: SelectionMode;
      square: boolean;
      shiftForMode: boolean;
      last: Point;
    }
  | { kind: 'move'; start: Selection; grabbed: Point; last: Point };

function modeFromPointer(e: ToolPointerEvent, fallback: SelectionMode): SelectionMode {
  if (e.shift && e.alt) return 'intersect';
  if (e.shift) return 'add';
  if (e.alt) return 'subtract';
  return fallback;
}

function optionMode(mode: 'new' | 'add' | 'subtract' | 'intersect'): SelectionMode {
  return mode === 'new' ? 'replace' : mode;
}

function createRect(origin: Point, current: Point, square: boolean): Rect {
  let dx = current.x - origin.x;
  let dy = current.y - origin.y;
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    dx = sx * side;
    dy = sy * side;
  }
  return { x: origin.x, y: origin.y, width: dx, height: dy };
}

export class MarqueeTool implements Tool {
  readonly id = 'marquee' as const;
  #drag: Drag | null = null;

  cursor(): string {
    return 'crosshair';
  }

  busy(): boolean {
    return this.#drag !== null;
  }

  deactivate(ctx: ToolContext): void {
    if (!this.#drag) return;
    this.#drag = null;
    ctx.requestOverlay();
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const existing = ctx.doc.selection;
    const fallback = optionMode(ctx.options.marquee.mode);
    const keyed = e.shift || e.alt;
    if (existing && !keyed && fallback === 'replace' && existing.contains(e.doc.x, e.doc.y)) {
      this.#drag = { kind: 'move', start: existing, grabbed: { ...e.doc }, last: { ...e.doc } };
      ctx.requestOverlay();
      return;
    }
    this.#drag = {
      kind: 'create',
      origin: { ...e.doc },
      current: { ...e.doc },
      mode: keyed ? modeFromPointer(e, fallback) : fallback,
      square: false,
      shiftForMode: e.shift,
      last: { ...e.doc },
    };
    ctx.requestOverlay();
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    if (!drag) return;
    if (drag.kind === 'move') {
      drag.last = { ...e.doc };
      ctx.requestOverlay();
      return;
    }
    updateCreateDrag(drag, e, ctx.spaceDown);
    ctx.requestOverlay();
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag) return;
    ctx.requestOverlay();
    if (drag.kind === 'move') {
      const dx = Math.round(e.doc.x - drag.grabbed.x);
      const dy = Math.round(e.doc.y - drag.grabbed.y);
      if (dx === 0 && dy === 0) return;
      ctx.commitSelection(drag.start.translate(dx, dy), 'move');
      return;
    }
    updateCreateDrag(drag, e, ctx.spaceDown);
    this.#commitCreate(drag, ctx);
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    const drag = this.#drag;
    if (!drag) return;
    if (drag.kind === 'move') {
      const dx = Math.round(drag.last.x - drag.grabbed.x);
      const dy = Math.round(drag.last.y - drag.grabbed.y);
      const bounds = drag.start.bounds;
      const preview = intersectRect(
        { ...bounds, x: bounds.x + dx, y: bounds.y + dy },
        { x: 0, y: 0, width: ctx.doc.width, height: ctx.doc.height },
      );
      if (preview) drawDocRect(g, ctx, preview);
      return;
    }
    const rect = createRect(drag.origin, drag.current, drag.square);
    if (Math.abs(rect.width) < MIN_DRAG && Math.abs(rect.height) < MIN_DRAG) return;
    drawDocRect(g, ctx, rect);
  }

  #commitCreate(drag: Extract<Drag, { kind: 'create' }>, ctx: ToolContext): void {
    const rect = createRect(drag.origin, drag.current, drag.square);
    if (Math.abs(rect.width) < MIN_DRAG && Math.abs(rect.height) < MIN_DRAG) {
      if (drag.mode === 'replace') ctx.commitSelection(null, 'deselect');
      return;
    }
    const next = Selection.fromRect(ctx.doc.width, ctx.doc.height, rect);
    const current = ctx.doc.selection;
    const combined = current
      ? current.combine(next, drag.mode)
      : drag.mode === 'subtract' || drag.mode === 'intersect'
        ? null
        : next;
    ctx.commitSelection(combined, drag.mode);
  }
}

function updateCreateDrag(
  drag: Extract<Drag, { kind: 'create' }>,
  e: ToolPointerEvent,
  spaceDown: boolean,
): void {
  if (spaceDown) {
    const dx = e.doc.x - drag.last.x;
    const dy = e.doc.y - drag.last.y;
    drag.origin.x += dx;
    drag.origin.y += dy;
    drag.current.x += dx;
    drag.current.y += dy;
  } else {
    drag.current = { ...e.doc };
  }
  if (!e.shift) drag.shiftForMode = false;
  drag.square = e.shift && !drag.shiftForMode;
  drag.last = { ...e.doc };
}

function drawDocRect(g: CanvasRenderingContext2D, ctx: ToolContext, rect: Rect): void {
  const a = ctx.viewport.toScreen({ x: rect.x, y: rect.y });
  const b = ctx.viewport.toScreen({ x: rect.x + rect.width, y: rect.y + rect.height });
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  g.save();
  g.setTransform(ctx.viewport.dpr, 0, 0, ctx.viewport.dpr, 0, 0);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 1;
  g.setLineDash([4, 4]);
  g.strokeRect(x + 0.5, y + 0.5, w, h);
  g.strokeStyle = '#000000';
  g.lineDashOffset = 4;
  g.strokeRect(x + 0.5, y + 0.5, w, h);
  g.restore();
}
