import { cropCursor } from '../cursors';
import { ratioRect } from './ratio';
import { cropCommand, normalizeCropRect } from '../../document/ops/crop';
import { clamp, type Point, type Rect } from '../../lib/geometry';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';

const HANDLE = 5;
const HIT = 8;
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

type Drag =
  | { kind: 'create'; origin: Point; current: Point }
  | { kind: 'adjust'; handle: Handle; start: Rect; grabbed: Point };

export class CropTool implements Tool {
  readonly id = 'crop' as const;
  #frame: Rect | null = null;
  #drag: Drag | null = null;

  cursor(ctx: ToolContext): string {
    if (this.#drag?.kind === 'adjust') return handleCursor(this.#drag.handle);
    if (this.#frame && ctx.hover) {
      const handle = hitHandle(this.#frame, ctx.viewport.toScreen(ctx.hover), ctx);
      if (handle) return handleCursor(handle);
    }
    return this.#drag ? 'crosshair' : cropCursor;
  }

  busy(): boolean {
    return this.#drag !== null;
  }

  hasFrame(): boolean {
    return this.#frame !== null;
  }

  activate(): void {
    this.#frame = null;
    this.#drag = null;
  }

  deactivate(ctx: ToolContext): void {
    this.#frame = null;
    this.#drag = null;
    ctx.setToolSession(false);
    ctx.requestOverlay();
  }

  commitSession(ctx: ToolContext): void {
    this.commit(ctx);
  }

  cancelSession(ctx: ToolContext): void {
    this.cancel(ctx);
  }

  cancel(ctx: ToolContext): void {
    this.#frame = null;
    this.#drag = null;
    ctx.setToolSession(false);
    ctx.requestOverlay();
  }

  commit(ctx: ToolContext): boolean {
    const frame = this.#frame;
    if (!frame) return false;
    const cmd = cropCommand(ctx.doc, frame, ctx.historyLabel('crop'));
    this.#frame = null;
    this.#drag = null;
    ctx.setToolSession(false);
    if (cmd) ctx.execute(cmd);
    ctx.requestRender();
    return !!cmd;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const handle = this.#frame ? hitHandle(this.#frame, e.screen, ctx) : null;
    if (handle && this.#frame) {
      this.#drag = { kind: 'adjust', handle, start: { ...this.#frame }, grabbed: { ...e.doc } };
      ctx.requestOverlay();
      return;
    }
    this.#drag = { kind: 'create', origin: { ...e.doc }, current: { ...e.doc } };
    ctx.requestOverlay();
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.#drag) return;
    if (this.#drag.kind === 'create') {
      this.#drag.current = { ...e.doc };
      this.#frame = previewRect(
        this.#drag.origin,
        this.#drag.current,
        ctx.doc.width,
        ctx.doc.height,
        ctx.options.cropRatio,
      );
      ctx.setToolSession(!!this.#frame);
      ctx.requestOverlay();
      return;
    }
    this.#frame = adjustRect(this.#drag.start, this.#drag.handle, this.#drag.grabbed, e.doc, ctx);
    ctx.setToolSession(!!this.#frame);
    ctx.requestOverlay();
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag) return;
    if (drag.kind === 'create') {
      this.#frame = previewRect(
        drag.origin,
        e.doc,
        ctx.doc.width,
        ctx.doc.height,
        ctx.options.cropRatio,
      );
    } else {
      this.#frame = adjustRect(drag.start, drag.handle, drag.grabbed, e.doc, ctx);
    }
    ctx.setToolSession(!!this.#frame);
    ctx.requestOverlay();
  }

  pointerCancel(ctx: ToolContext): void {
    if (!this.#drag) return;
    this.#drag = null;
    ctx.setToolSession(!!this.#frame);
    ctx.requestOverlay();
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!this.#frame) return false;
      this.commit(ctx);
      return true;
    }
    if (e.code === 'Escape') {
      if (!this.#frame && !this.#drag) return false;
      this.cancel(ctx);
      return true;
    }
    return false;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    const frame = this.#frame;
    if (!frame) return;
    const vp = ctx.viewport;
    const a = vp.toScreen({ x: frame.x, y: frame.y });
    const b = vp.toScreen({ x: frame.x + frame.width, y: frame.y + frame.height });
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);
    const doc = vp.toScreen({ x: 0, y: 0 });
    const docBr = vp.toScreen({ x: ctx.doc.width, y: ctx.doc.height });
    g.save();
    g.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath();
    g.rect(doc.x, doc.y, docBr.x - doc.x, docBr.y - doc.y);
    g.rect(x, y, w, h);
    g.fill('evenodd');
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.setLineDash([]);
    g.strokeRect(x + 0.5, y + 0.5, w, h);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#000000';
    for (const p of handleCenters(x, y, w, h)) {
      g.fillRect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE);
      g.strokeRect(p.x - HANDLE / 2 + 0.5, p.y - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1);
    }
    g.restore();
  }
}

function previewRect(
  origin: Point,
  current: Point,
  docW: number,
  docH: number,
  ratio?: number,
): Rect | null {
  if (ratio) return ratioRect(origin, current, docW, docH, ratio);
  return normalizeCropRect(
    { x: origin.x, y: origin.y, width: current.x - origin.x, height: current.y - origin.y },
    docW,
    docH,
  );
}

function adjustRect(
  start: Rect,
  handle: Handle,
  grabbed: Point,
  current: Point,
  ctx: ToolContext,
): Rect | null {
  const dx = current.x - grabbed.x;
  const dy = current.y - grabbed.y;
  let x = start.x;
  let y = start.y;
  let r = start.x + start.width;
  let b = start.y + start.height;
  if (handle === 'move') {
    const nx = start.x + dx;
    const ny = start.y + dy;
    x = clamp(Math.round(nx), 0, ctx.doc.width - start.width);
    y = clamp(Math.round(ny), 0, ctx.doc.height - start.height);
    return { x, y, width: start.width, height: start.height };
  }
  if (handle.includes('w')) x = start.x + dx;
  if (handle.includes('e')) r = start.x + start.width + dx;
  if (handle.includes('n')) y = start.y + dy;
  if (handle.includes('s')) b = start.y + start.height + dy;
  if (ctx.options.cropRatio) {
    const west = handle.includes('w'),
      north = handle.includes('n');
    const axis = handle.length > 1 ? 'both' : handle === 'n' || handle === 's' ? 'y' : 'x';
    return (
      ratioRect(
        { x: west ? r : x, y: north ? b : y },
        { x: west ? x : r, y: north ? y : b },
        ctx.doc.width,
        ctx.doc.height,
        ctx.options.cropRatio,
        axis,
      ) ?? start
    );
  }
  return (
    normalizeCropRect({ x, y, width: r - x, height: b - y }, ctx.doc.width, ctx.doc.height) ?? start
  );
}

function handleCenters(x: number, y: number, w: number, h: number): Point[] {
  return [
    { x, y },
    { x: x + w / 2, y },
    { x: x + w, y },
    { x: x + w, y: y + h / 2 },
    { x: x + w, y: y + h },
    { x: x + w / 2, y: y + h },
    { x, y: y + h },
    { x, y: y + h / 2 },
  ];
}

function hitHandle(frame: Rect, screen: Point, ctx: ToolContext): Handle | null {
  const a = ctx.viewport.toScreen({ x: frame.x, y: frame.y });
  const b = ctx.viewport.toScreen({ x: frame.x + frame.width, y: frame.y + frame.height });
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);
  const names: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const pts = handleCenters(x, y, w, h);
  let best: Handle | null = null;
  let bestDist = HIT * HIT;
  for (let i = 0; i < names.length; i++) {
    const dx = screen.x - pts[i]!.x;
    const dy = screen.y - pts[i]!.y;
    const dist = dx * dx + dy * dy;
    if (dist <= bestDist) {
      bestDist = dist;
      best = names[i]!;
    }
  }
  if (best) return best;
  if (screen.x >= x && screen.x <= x + w && screen.y >= y && screen.y <= y + h) return 'move';
  return null;
}

function handleCursor(handle: Handle): string {
  if (handle === 'n' || handle === 's') return 'ns-resize';
  if (handle === 'e' || handle === 'w') return 'ew-resize';
  if (handle === 'nw' || handle === 'se') return 'nwse-resize';
  if (handle === 'ne' || handle === 'sw') return 'nesw-resize';
  return 'move';
}
