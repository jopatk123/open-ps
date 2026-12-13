import { Selection, type SelectionMode } from '../../document/Selection';
import { featherSelection } from '../../filters/feather';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import { combineSelection, optionMode, pointerSelectionMode } from '../selectionMode';
import type { MarqueeShape, Tool, ToolContext, ToolPointerEvent } from '../Tool';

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
      mode: keyed ? pointerSelectionMode(e, ctx.options.marquee.mode) : fallback,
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
      this.#commitMove(drag, e.doc, ctx);
      return;
    }
    updateCreateDrag(drag, e, ctx.spaceDown);
    this.#commitCreate(drag, ctx);
  }

  pointerCancel(ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag) return;
    ctx.requestOverlay();
    if (drag.kind === 'move') {
      this.#commitMove(drag, drag.last, ctx);
      return;
    }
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
      if (preview) drawDocShape(g, ctx, preview, 'rect');
      return;
    }
    const rect = createRect(drag.origin, drag.current, drag.square);
    if (Math.abs(rect.width) < MIN_DRAG && Math.abs(rect.height) < MIN_DRAG) return;
    drawDocShape(g, ctx, rect, ctx.options.marquee.shape);
  }

  #commitMove(drag: Extract<Drag, { kind: 'move' }>, point: Point, ctx: ToolContext): void {
    const dx = Math.round(point.x - drag.grabbed.x);
    const dy = Math.round(point.y - drag.grabbed.y);
    if (dx === 0 && dy === 0) return;
    ctx.commitSelection(drag.start.translate(dx, dy), 'move');
  }

  #commitCreate(drag: Extract<Drag, { kind: 'create' }>, ctx: ToolContext): void {
    const rect = createRect(drag.origin, drag.current, drag.square);
    if (Math.abs(rect.width) < MIN_DRAG && Math.abs(rect.height) < MIN_DRAG) {
      if (drag.mode === 'replace') ctx.commitSelection(null, 'deselect');
      return;
    }
    const shape = ctx.options.marquee.shape;
    const raw =
      shape === 'ellipse'
        ? Selection.fromEllipse(ctx.doc.width, ctx.doc.height, rect)
        : Selection.fromRect(ctx.doc.width, ctx.doc.height, rect);
    const next = featherSelection(raw, ctx.options.marquee.feather);
    ctx.commitSelection(combineSelection(ctx.doc.selection, next, drag.mode), drag.mode);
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

function drawDocShape(
  g: CanvasRenderingContext2D,
  ctx: ToolContext,
  rect: Rect,
  shape: MarqueeShape,
): void {
  const a = ctx.viewport.toScreen({ x: rect.x, y: rect.y });
  const b = ctx.viewport.toScreen({ x: rect.x + rect.width, y: rect.y + rect.height });
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  g.save();
  g.setTransform(ctx.viewport.dpr, 0, 0, ctx.viewport.dpr, 0, 0);
  g.lineWidth = 1;
  const stroke = (color: string, offset: number) => {
    g.strokeStyle = color;
    g.lineDashOffset = offset;
    g.setLineDash([4, 4]);
    if (shape === 'ellipse') {
      g.beginPath();
      g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      g.stroke();
    } else {
      g.strokeRect(x + 0.5, y + 0.5, w, h);
    }
  };
  stroke('#ffffff', 0);
  stroke('#000000', 4);
  const label = `X ${Math.round(Math.min(rect.x, rect.x + rect.width))}  Y ${Math.round(Math.min(rect.y, rect.y + rect.height))}   ${Math.round(Math.abs(rect.width))} × ${Math.round(Math.abs(rect.height))} px`;
  g.font = '12px sans-serif';
  const boxWidth = g.measureText(label).width + 14;
  const left = Math.max(0, Math.min(x + w + 8, ctx.viewport.cssWidth - boxWidth));
  const top = Math.max(0, Math.min(y + h + 8, ctx.viewport.cssHeight - 22));
  g.fillStyle = '#222d';
  g.fillRect(left, top, boxWidth, 22);
  g.fillStyle = '#fff';
  g.fillText(label, left + 7, top + 15);
  g.restore();
}
