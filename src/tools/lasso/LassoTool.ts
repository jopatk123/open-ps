import { selectionCursor } from '../cursors';
import { Selection, type SelectionMode } from '../../document/Selection';
import { featherSelection } from '../../filters/feather';
import type { Point } from '../../lib/geometry';
import { combineSelection, pointerSelectionMode } from '../selectionMode';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export class LassoTool implements Tool {
  readonly id = 'lasso' as const;
  #points: Point[] = [];
  #free = false;
  #mode: SelectionMode = 'replace';
  #lastClick = 0;

  cursor(ctx: ToolContext) {
    return selectionCursor(
      'lasso',
      ctx,
      ctx.options.lasso.mode,
      this.#points.length ? this.#mode : undefined,
    );
  }
  busy() {
    return this.#free;
  }

  deactivate(ctx: ToolContext) {
    this.#points = [];
    this.#free = false;
    ctx.setToolSession(false);
    ctx.requestOverlay();
  }
  cancelSession(ctx: ToolContext) {
    this.deactivate(ctx);
  }
  pointerCancel(ctx: ToolContext) {
    this.deactivate(ctx);
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext) {
    const { polygon, mode } = ctx.options.lasso;
    const points = this.#points;
    if (!points.length) {
      this.#mode = pointerSelectionMode(e, mode);
      this.#free = !polygon;
      ctx.setToolSession(true);
    } else {
      const now = performance.now();
      const nearLast = distance(points.at(-1)!, e.doc) * ctx.viewport.zoom < 3;
      if (
        points.length >= 3 &&
        (distance(points[0]!, e.doc) * ctx.viewport.zoom <= 6 ||
          (nearLast && now - this.#lastClick < 450))
      ) {
        this.commitSession(ctx);
        return;
      }
      if (nearLast) return;
    }
    points.push(e.doc);
    this.#lastClick = performance.now();
    ctx.requestOverlay();
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext) {
    if (!this.#free) return;
    for (const point of [...e.coalesced, e.doc]) {
      if (distance(this.#points.at(-1)!, point) * ctx.viewport.zoom >= 0.75)
        this.#points.push(point);
    }
    ctx.requestOverlay();
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext) {
    if (!this.#free) return;
    this.pointerMove(e, ctx);
    this.commitSession(ctx);
  }

  commitSession(ctx: ToolContext) {
    const points = this.#points;
    this.deactivate(ctx);
    if (points.length < 3) return;
    const { doc } = ctx;
    const raw = Selection.fromPolygon(doc.width, doc.height, points);
    if (raw.isEmpty()) return;
    const next = featherSelection(raw, ctx.options.lasso.feather);
    ctx.commitSelection(combineSelection(doc.selection, next, this.#mode), this.#mode);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext) {
    if (!this.#points.length) return false;
    if (e.code === 'Escape') this.deactivate(ctx);
    else if (this.#free) return false;
    else if (e.code === 'Backspace') {
      this.#points.pop();
      if (!this.#points.length) this.deactivate(ctx);
      else ctx.requestOverlay();
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (this.#points.length >= 3) this.commitSession(ctx);
    } else return false;
    return true;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext) {
    if (!this.#points.length) return;
    const v = ctx.viewport;
    const start = v.toScreen(this.#points[0]!);
    g.save();
    g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    g.beginPath();
    g.moveTo(start.x, start.y);
    for (const p of this.#points) {
      const s = v.toScreen(p);
      g.lineTo(s.x, s.y);
    }
    if (!this.#free && ctx.hover) {
      const end = v.toScreen(ctx.hover);
      g.lineTo(end.x, end.y);
    }
    if (this.#free) g.closePath();
    g.lineWidth = 1;
    g.strokeStyle = '#fff';
    g.stroke();
    g.strokeStyle = '#111';
    g.setLineDash([4, 4]);
    g.stroke();
    if (!this.#free) {
      g.setLineDash([]);
      g.fillStyle = '#fff';
      for (const point of this.#points) {
        const s = v.toScreen(point);
        const size = point === this.#points[0] ? 8 : 5;
        g.fillRect(s.x - size / 2, s.y - size / 2, size, size);
        g.strokeRect(s.x - size / 2, s.y - size / 2, size, size);
      }
    }
    g.restore();
  }
}
