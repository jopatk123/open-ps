import type { DocumentId } from '../../lib/id';
import type { Point } from '../../lib/geometry';
import { Selection, type SelectionMode } from '../../document/Selection';
import { combineSelection } from '../selectionMode';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { straightAnchor, type PathAnchor } from './path';

const MIN_POINTS = 3;
const CLOSE_HIT_PX = 8;
const HANDLE = 5;
const DUP_EPS = 0.5;

export class PenTool implements Tool {
  readonly id = 'pen' as const;
  #docId: DocumentId | null = null;
  #anchors: PathAnchor[] = [];
  #closed = false;

  cursor(): string {
    return 'crosshair';
  }

  busy(): boolean {
    return false;
  }

  canCommit(): boolean {
    return this.#anchors.length >= MIN_POINTS;
  }

  hasPath(): boolean {
    return this.#anchors.length > 0;
  }

  activate(): void {
    this.#reset();
  }

  deactivate(ctx: ToolContext): void {
    this.#reset();
    ctx.setToolSession(false);
    ctx.requestOverlay();
  }

  commitSession(ctx: ToolContext): void {
    this.commit(ctx, 'replace');
  }

  cancelSession(ctx: ToolContext): void {
    this.cancel(ctx);
  }

  cancel(ctx: ToolContext): void {
    this.#reset();
    ctx.setToolSession(false);
    ctx.requestOverlay();
  }

  commit(ctx: ToolContext, mode: SelectionMode): boolean {
    this.#syncDoc(ctx);
    if (!this.canCommit()) return false;
    const next = Selection.fromPolygon(
      ctx.doc.width,
      ctx.doc.height,
      this.#anchors.map((a) => a.point),
    );
    this.#reset();
    ctx.setToolSession(false);
    if (!next.isEmpty()) {
      const combined = combineSelection(ctx.doc.selection, next, mode);
      ctx.commitSelection(combined, combined ? mode : 'deselect');
    }
    ctx.requestOverlay();
    return true;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    this.#syncDoc(ctx);
    if (this.#closed) return;
    if (this.#anchors.length >= MIN_POINTS && hitStart(this.#anchors[0]!.point, e.screen, ctx)) {
      this.#closed = true;
      this.#syncSession(ctx);
      return;
    }
    const last = this.#anchors.at(-1);
    if (last && Math.hypot(e.doc.x - last.point.x, e.doc.y - last.point.y) < DUP_EPS) return;
    this.#anchors.push(straightAnchor(e.doc));
    this.#syncSession(ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    this.#syncDoc(ctx);
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!this.canCommit()) return false;
      this.commit(ctx, modeFromMods(e.shiftKey, e.altKey));
      return true;
    }
    if (e.code === 'Escape') {
      if (this.#anchors.length === 0) return false;
      this.cancel(ctx);
      return true;
    }
    if (e.code === 'Backspace') {
      if (this.#anchors.length === 0) return false;
      if (this.#closed) this.#closed = false;
      else this.#anchors.pop();
      this.#syncSession(ctx);
      return true;
    }
    return false;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    if (this.#docId !== ctx.doc.id || this.#anchors.length === 0) return;
    const pts = this.#anchors.map((a) => ctx.viewport.toScreen(a.point));
    const hover = ctx.hover ? ctx.viewport.toScreen(ctx.hover) : null;
    const closing =
      this.#closed ||
      (hover !== null &&
        this.#anchors.length >= MIN_POINTS &&
        hitStart(this.#anchors[0]!.point, hover, ctx));
    g.save();
    g.setTransform(ctx.viewport.dpr, 0, 0, ctx.viewport.dpr, 0, 0);
    g.lineWidth = 1;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    strokePoly(g, pts, closing);
    if (!this.#closed && hover && pts.length > 0) {
      const last = pts[pts.length - 1]!;
      const rubber = closing ? pts[0]! : hover;
      strokeSegment(g, last, rubber);
    }
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#000000';
    g.setLineDash([]);
    for (const p of pts) {
      g.fillRect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE);
      g.strokeRect(p.x - HANDLE / 2 + 0.5, p.y - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1);
    }
    g.restore();
  }

  #syncDoc(ctx: ToolContext): void {
    if (this.#docId === ctx.doc.id) return;
    this.#reset();
    this.#docId = ctx.doc.id;
  }

  #syncSession(ctx: ToolContext): void {
    ctx.setToolSession(this.#anchors.length > 0);
    ctx.requestOverlay();
  }

  #reset(): void {
    this.#anchors = [];
    this.#closed = false;
    this.#docId = null;
  }
}

export function modeFromMods(shift: boolean, alt: boolean): SelectionMode {
  if (shift && alt) return 'intersect';
  if (shift) return 'add';
  if (alt) return 'subtract';
  return 'replace';
}

function hitStart(start: Point, screen: Point, ctx: ToolContext): boolean {
  const a = ctx.viewport.toScreen(start);
  const dx = screen.x - a.x;
  const dy = screen.y - a.y;
  return dx * dx + dy * dy <= CLOSE_HIT_PX * CLOSE_HIT_PX;
}

function strokePoly(g: CanvasRenderingContext2D, pts: Point[], closed: boolean): void {
  if (pts.length === 0) return;
  g.beginPath();
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  if (closed && pts.length >= 2) g.closePath();
  dashStroke(g);
}

function strokeSegment(g: CanvasRenderingContext2D, a: Point, b: Point): void {
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  dashStroke(g);
}

function dashStroke(g: CanvasRenderingContext2D): void {
  g.strokeStyle = '#ffffff';
  g.setLineDash([4, 4]);
  g.lineDashOffset = 0;
  g.stroke();
  g.strokeStyle = '#000000';
  g.lineDashOffset = 4;
  g.stroke();
}
