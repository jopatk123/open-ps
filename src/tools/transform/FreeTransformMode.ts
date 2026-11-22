import { LayerSurfaceSizeError } from '../../document/ops/canvasGeometry';
import { cloneBlock, extractSelectionSprite, layerRect } from '../../document/ops/floatPixels';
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
  | { kind: 'scale'; start: TransformBox; handle: ScaleHandle };

export class FreeTransformMode {
  readonly #layer: Layer;
  readonly #revision: number;
  readonly #source: PixelBlock;
  readonly #sourceRect: Rect;
  readonly #selection: Selection | null;
  readonly #aspect: number;
  #box: TransformBox;
  #drag: Drag | null = null;
  #closed = false;

  private constructor(
    layer: Layer,
    revision: number,
    source: PixelBlock,
    sourceRect: Rect,
    selection: Selection | null,
    box: TransformBox,
  ) {
    this.#layer = layer;
    this.#revision = revision;
    this.#source = source;
    this.#sourceRect = sourceRect;
    this.#selection = selection;
    this.#box = box;
    this.#aspect = Math.abs(sourceRect.width / sourceRect.height) || 1;
  }

  static start(ctx: ToolContext): FreeTransformMode | null {
    const layer = ctx.doc.activeLayer;
    if (!layer) return null;
    const selection = ctx.doc.selection;
    if (selection?.isEmpty()) return null;
    if (selection) {
      const sprite = extractSelectionSprite(layer, selection);
      const sourceRect = sprite?.rect ?? { ...selection.bounds };
      if (sourceRect.width < 1 || sourceRect.height < 1) return null;
      const source = sprite?.pixels ?? emptyBlock(sourceRect);
      return new FreeTransformMode(
        layer,
        ctx.doc.history.revision,
        source,
        sourceRect,
        selection,
        boxFromRect(sourceRect),
      );
    }
    const sourceRect = layerRect(layer);
    if (sourceRect.width < 1 || sourceRect.height < 1) return null;
    const source = readPixels(layer.surface, {
      x: 0,
      y: 0,
      width: layer.surface.width,
      height: layer.surface.height,
    });
    return new FreeTransformMode(
      layer,
      ctx.doc.history.revision,
      cloneBlock(source),
      sourceRect,
      null,
      boxFromRect(sourceRect),
    );
  }

  get closed(): boolean {
    return this.#closed;
  }

  busy(): boolean {
    return this.#drag !== null;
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
    if (!this.#current(ctx)) return;
    const hit = hitTest(this.#box, e.screen, ctx);
    if (!hit) return;
    if (hit === 'move') this.#drag = { kind: 'move', start: this.#box, origin: { ...e.doc } };
    else if (hit === 'rotate')
      this.#drag = { kind: 'rotate', start: this.#box, origin: { ...e.doc } };
    else this.#drag = { kind: 'scale', start: this.#box, handle: hit };
    ctx.requestOverlay();
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.#drag || !this.#current(ctx)) return;
    this.#box = nextBox(this.#drag, e, this.#aspect);
    this.#preview(ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag || !this.#current(ctx)) return;
    this.#box = nextBox(drag, e, this.#aspect);
    this.#preview(ctx);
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
    if (!this.#current(ctx)) {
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

  #current(ctx: ToolContext): boolean {
    return ctx.doc.activeLayer === this.#layer && ctx.doc.history.revision === this.#revision;
  }

  #preview(ctx: ToolContext): void {
    ctx.setLivePaint({
      type: 'transform',
      layerId: this.#layer.id,
      rect: liveTransformRect(this.#sourceRect, this.#box),
      source: this.#source,
      sourceRect: this.#sourceRect,
      box: this.#box,
      erase: this.#selection !== null,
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

function emptyBlock(rect: Rect): PixelBlock {
  return {
    data: new Uint8ClampedArray(rect.width * rect.height * 4),
    width: rect.width,
    height: rect.height,
  };
}

function nextBox(drag: Drag, e: ToolPointerEvent, aspect: number): TransformBox {
  if (drag.kind === 'move') return applyMove(drag.start, drag.origin, e.doc);
  if (drag.kind === 'rotate') return applyRotate(drag.start, drag.origin, e.doc, e.shift);
  return applyScale(drag.start, drag.handle, e.doc, { alt: e.alt, shift: e.shift, aspect });
}

function hitTest(box: TransformBox, screen: Point, ctx: ToolContext): TransformHit | null {
  const vp = ctx.viewport;
  let best: ScaleHandle | null = null;
  let bestDist = HIT * HIT;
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
  const expanded = { ...box, width: box.width + pad * 2, height: box.height + pad * 2 };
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
