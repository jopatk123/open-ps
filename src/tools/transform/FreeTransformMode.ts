import { LayerSurfaceSizeError } from '../../document/ops/canvasGeometry';
import type { Document } from '../../document/Document';
import { extractSelectionSprite, layerRect } from '../../document/ops/floatPixels';
import { freeTransformCommand, liveTransformRect } from '../../document/ops/transform';
import type { Layer } from '../../document/Layer';
import type { Selection } from '../../document/Selection';
import { readPixels, type PixelBlock } from '../../document/surface';
import {
  aabbOf,
  applyMove,
  applyRotate,
  applyScale,
  containsLocal,
  corners,
  handlePoint,
  integerTranslation,
  SCALE_HANDLES,
  boxFromRect,
  type ScaleHandle,
  type TransformBox,
  type TransformHit,
} from '../../lib/affine';
import type { Point, Rect } from '../../lib/geometry';
import type { ToolContext, ToolPointerEvent } from '../Tool';

const HANDLE = 5;
const HIT = 8;

type Drag =
  | { kind: 'move'; start: TransformBox; origin: Point }
  | { kind: 'rotate'; start: TransformBox; origin: Point }
  | { kind: 'scale'; start: TransformBox; handle: ScaleHandle; offset: Point };

export class FreeTransformMode {
  readonly #doc: Document;
  readonly #layer: Layer;
  readonly #revision: number;
  readonly #source: PixelBlock | null;
  readonly #sourceRect: Rect;
  readonly #selection: Selection | null;
  readonly #aspect: number;
  #box: TransformBox;
  #drag: Drag | null = null;
  #closed = false;

  private constructor(
    doc: Document,
    layer: Layer,
    source: PixelBlock | null,
    sourceRect: Rect,
    selection: Selection | null,
  ) {
    this.#doc = doc;
    this.#layer = layer;
    this.#revision = doc.history.revision;
    this.#source = source;
    this.#sourceRect = sourceRect;
    this.#selection = selection;
    this.#box = boxFromRect(sourceRect);
    this.#aspect = sourceRect.width / sourceRect.height;
  }

  static start(ctx: ToolContext): FreeTransformMode | null {
    const layer = ctx.doc.activeLayer;
    if (!layer || layer.locked) return null;
    const selection = ctx.doc.selection;
    if (selection?.isEmpty()) return null;
    const sourceRect = selection?.bounds ?? layerRect(layer);
    if (sourceRect.width < 1 || sourceRect.height < 1) return null;
    const source = selection
      ? (extractSelectionSprite(layer, selection, sourceRect)?.pixels ?? null)
      : readPixels(layer.surface, { ...sourceRect, x: 0, y: 0 });
    return new FreeTransformMode(ctx.doc, layer, source, sourceRect, selection);
  }

  get closed(): boolean {
    return this.#closed;
  }

  busy(): boolean {
    return this.#drag !== null;
  }

  isCurrent(doc: Document): boolean {
    return (
      !this.#closed &&
      doc === this.#doc &&
      doc.activeLayer === this.#layer &&
      doc.selection === this.#selection &&
      doc.history.revision === this.#revision
    );
  }

  cursor(ctx: ToolContext): string {
    if (this.#drag?.kind === 'move') return 'move';
    if (this.#drag?.kind === 'rotate') return 'grabbing';
    if (this.#drag?.kind === 'scale') return handleCursor(this.#drag.handle, this.#box.rotation);
    if (!ctx.hover) return 'default';
    const hit = hitTest(this.#box, ctx.viewport.toScreen(ctx.hover), ctx);
    if (!hit) return 'default';
    if (hit === 'move') return 'move';
    if (hit === 'rotate') return 'grab';
    return handleCursor(hit, this.#box.rotation);
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.isCurrent(ctx.doc)) return;
    const hit = hitTest(this.#box, e.screen, ctx);
    if (!hit) return;
    if (hit === 'move') this.#drag = { kind: 'move', start: this.#box, origin: { ...e.doc } };
    else if (hit === 'rotate')
      this.#drag = { kind: 'rotate', start: this.#box, origin: { ...e.doc } };
    else {
      const handle = handlePoint(this.#box, hit);
      this.#drag = {
        kind: 'scale',
        start: this.#box,
        handle: hit,
        offset: { x: handle.x - e.doc.x, y: handle.y - e.doc.y },
      };
    }
    ctx.requestOverlay();
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.#drag || !this.isCurrent(ctx.doc)) return;
    this.#box = nextBox(this.#drag, e, this.#aspect);
    this.#preview(ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag || !this.isCurrent(ctx.doc)) return;
    this.#box = nextBox(drag, e, this.#aspect);
    this.#preview(ctx);
  }

  pointerCancel(ctx: ToolContext): void {
    this.#drag = null;
    ctx.requestOverlay();
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      this.commit(ctx);
      return true;
    }
    if (e.code === 'Escape') {
      this.cancel(ctx);
      return true;
    }
    return false;
  }

  commit(ctx: ToolContext): boolean {
    if (!this.isCurrent(ctx.doc)) {
      this.cancel(ctx);
      return false;
    }
    try {
      const cmd = freeTransformCommand({
        layer: this.#layer,
        source: this.#source,
        sourceRect: this.#sourceRect,
        box: this.#box,
        selection: this.#selection,
        label: ctx.historyLabel('freeTransform'),
      });
      this.#end(ctx);
      if (cmd) ctx.execute(cmd);
      ctx.requestRender();
      return true;
    } catch (error) {
      if (!(error instanceof LayerSurfaceSizeError)) throw error;
      this.#drag = null;
      ctx.reportLayerSurfaceTooLarge(error.width, error.height);
      return false;
    }
  }

  cancel(ctx: ToolContext): void {
    this.#end(ctx);
    ctx.requestRender();
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    const vp = ctx.viewport;
    const pts = corners(this.#box).map((p) => vp.toScreen(p));
    const center = vp.toScreen({ x: this.#box.cx, y: this.#box.cy });
    g.save();
    g.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
    g.beginPath();
    g.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < 4; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
    g.closePath();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.setLineDash([4, 4]);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = '#000000';
    g.beginPath();
    g.moveTo(center.x - 4, center.y);
    g.lineTo(center.x + 4, center.y);
    g.moveTo(center.x, center.y - 4);
    g.lineTo(center.x, center.y + 4);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#000000';
    for (const handle of SCALE_HANDLES) {
      const p = vp.toScreen(handlePoint(this.#box, handle));
      g.fillRect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE);
      g.strokeRect(p.x - HANDLE / 2 + 0.5, p.y - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1);
    }
    g.restore();
  }

  #preview(ctx: ToolContext): void {
    const shift = integerTranslation(this.#box, this.#sourceRect);
    if (shift?.x === 0 && shift.y === 0) {
      ctx.setLivePaint(null);
      ctx.requestRender();
      return;
    }
    ctx.setLivePaint({
      type: 'transform',
      layerId: this.#layer.id,
      rect: liveTransformRect(this.#sourceRect, this.#box),
      source: this.#source,
      sourceRect: this.#sourceRect,
      box: this.#box,
      selection: this.#selection,
    });
    ctx.requestRender();
  }

  #end(ctx: ToolContext): void {
    this.#drag = null;
    this.#closed = true;
    ctx.setLivePaint(null);
    ctx.setToolSession(false);
    ctx.requestOverlay();
  }
}

function nextBox(drag: Drag, e: ToolPointerEvent, aspect: number): TransformBox {
  if (drag.kind === 'move') return applyMove(drag.start, drag.origin, e.doc);
  if (drag.kind === 'rotate') return applyRotate(drag.start, drag.origin, e.doc, e.shift);
  const point = { x: e.doc.x + drag.offset.x, y: e.doc.y + drag.offset.y };
  return applyScale(drag.start, drag.handle, point, { alt: e.alt, shift: e.shift, aspect });
}

function hitTest(box: TransformBox, screen: Point, ctx: ToolContext): TransformHit | null {
  const vp = ctx.viewport;
  let best: ScaleHandle | null = null;
  const radius = Math.min(HIT, (Math.min(Math.abs(box.width), Math.abs(box.height)) * vp.zoom) / 4);
  let bestDist = radius * radius;
  for (const handle of SCALE_HANDLES) {
    const p = vp.toScreen(handlePoint(box, handle));
    const dx = screen.x - p.x;
    const dy = screen.y - p.y;
    const dist = dx * dx + dy * dy;
    if (dist <= bestDist) {
      bestDist = dist;
      best = handle;
    }
  }
  if (best) return best;
  const doc = vp.toDoc(screen);
  if (containsLocal(box, doc)) return 'move';
  const pad = HIT / Math.max(vp.zoom, 0.01);
  const expanded = {
    ...box,
    width: Math.abs(box.width) + pad * 2,
    height: Math.abs(box.height) + pad * 2,
  };
  if (containsLocal(expanded, doc)) return 'rotate';
  const aabb = aabbOf(box);
  const grow = 48 / Math.max(vp.zoom, 0.01);
  if (
    doc.x >= aabb.x - grow &&
    doc.y >= aabb.y - grow &&
    doc.x <= aabb.x + aabb.width + grow &&
    doc.y <= aabb.y + aabb.height + grow
  ) {
    return 'rotate';
  }
  return null;
}

function handleCursor(handle: ScaleHandle, rotation: number): string {
  const base: Record<ScaleHandle, number> = {
    e: 0,
    se: Math.PI / 4,
    s: Math.PI / 2,
    sw: (3 * Math.PI) / 4,
    w: Math.PI,
    nw: (5 * Math.PI) / 4,
    n: (3 * Math.PI) / 2,
    ne: (7 * Math.PI) / 4,
  };
  const names = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;
  const idx = Math.round((rotation + base[handle]) / (Math.PI / 4)) & 3;
  return names[idx]!;
}
