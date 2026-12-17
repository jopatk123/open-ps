import { rotateCursor } from '../cursors';
import { LayerSurfaceSizeError } from '../../document/ops/canvasGeometry';
import type { Document } from '../../document/Document';
import { extractSelectionSprite, layerRect } from '../../document/ops/floatPixels';
import { freeTransformCommand, liveTransformRect } from '../../document/ops/transform';
import type { Layer } from '../../document/Layer';
import type { Selection } from '../../document/Selection';
import { readPixels, type PixelBlock } from '../../document/surface';
import {
  applyMove,
  applyRotate,
  applyScale,
  handlePoint,
  integerTranslation,
  boxFromRect,
  type ScaleHandle,
  type TransformBox,
} from '../../lib/affine';
import type { Point, Rect } from '../../lib/geometry';
import type { ToolContext, ToolPointerEvent } from '../Tool';

import { drawGuides, type Guide } from '../move/snapGuides';
import {
  collectTargets,
  snapAngle,
  snapMove,
  snapScale,
  type Targets,
  type Alignment,
} from './snapping';
import { drawTransform, handleCursor, hitTest } from './overlay';
import { editBox, normalizeAngle, type TransformEdit } from './parameters';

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
  #pointer: Point | null = null;
  #targets?: Targets;
  #guides: Guide[] = [];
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
  }

  static start(ctx: ToolContext): FreeTransformMode | null {
    const layer = ctx.doc.activeLayer;
    if (!layer || layer.adjustment || layer.locked) return null;
    const selection = ctx.doc.selection;
    if (selection?.isEmpty()) return null;
    const sourceRect = selection?.bounds ?? layerRect(layer);
    if (sourceRect.width < 1 || sourceRect.height < 1) return null;
    const source = selection
      ? (extractSelectionSprite(layer, selection, sourceRect)?.pixels ?? null)
      : readPixels(layer.surface, { ...sourceRect, x: 0, y: 0 });
    return new FreeTransformMode(ctx.doc, layer, source, sourceRect, selection);
  }

  get box(): Readonly<TransformBox> {
    return this.#box;
  }
  get sourceRect(): Readonly<Rect> {
    return this.#sourceRect;
  }

  edit(edit: TransformEdit, ctx: ToolContext) {
    if (this.busy() || !this.isCurrent(ctx.doc)) return;
    this.#box = editBox(this.#box, this.#sourceRect, edit, ctx.options.transformLinked ?? true);
    this.#preview(ctx);
  }

  canDoubleClick(screen: Point, ctx: ToolContext) {
    return !ctx.spaceDown && !this.busy() && hitTest(this.#box, screen, ctx.viewport) === 'move';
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
    const rotation = () =>
      rotateCursor(
        (ctx.hover?.x ?? this.#box.cx) - this.#box.cx,
        (ctx.hover?.y ?? this.#box.cy) - this.#box.cy,
      );
    if (this.#drag?.kind === 'rotate') return rotation();
    if (this.#drag?.kind === 'scale') return handleCursor(this.#drag.handle, this.#box);
    if (!ctx.hover) return 'default';
    const hit = hitTest(this.#box, ctx.viewport.toScreen(ctx.hover), ctx.viewport);
    if (!hit) return 'default';
    if (hit === 'move') return 'move';
    if (hit === 'rotate') return rotation();
    return handleCursor(hit, this.#box);
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (!this.isCurrent(ctx.doc)) return;
    const hit = hitTest(this.#box, e.screen, ctx.viewport);
    if (!hit) return;
    this.#pointer = null;
    this.#guides = [];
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
    this.#pointer = e.screen;
    const result = this.#dragResult(this.#drag, e, ctx);
    this.#box = result.box;
    this.#guides = result.guides;
    this.#preview(ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag || !this.isCurrent(ctx.doc)) return;
    this.#box = this.#dragResult(drag, e, ctx).box;
    this.#preview(ctx);
  }

  pointerCancel(ctx: ToolContext): void {
    this.#drag = null;
    ctx.requestOverlay();
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (!this.busy() && !ctx.spaceDown && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const step = e.shiftKey ? 10 : 1;
      const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
      const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
      if (dx || dy) {
        this.edit(
          dx
            ? { field: 'cx', value: this.#box.cx + dx }
            : { field: 'cy', value: this.#box.cy + dy },
          ctx,
        );
        return true;
      }
    }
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
    const tip =
      this.#drag && this.#pointer
        ? { at: this.#pointer, text: dragLabel(this.#drag, this.#box) }
        : null;
    if (this.#drag) drawGuides(g, ctx, this.#guides, '#ff24bd');
    drawTransform(g, ctx.viewport, this.#box, tip);
  }

  #snapTargets(): Targets {
    return (this.#targets ??= collectTargets(this.#doc));
  }

  #dragResult(drag: Drag, e: ToolPointerEvent, ctx: ToolContext): Alignment {
    const { start } = drag;
    const snap = ctx.options.transformSnap !== false && !e.ctrl;
    const zoom = ctx.viewport.zoom;
    if (drag.kind === 'rotate') {
      if (e.doc.x === drag.origin.x && e.doc.y === drag.origin.y) return { box: start, guides: [] };
      const box = applyRotate(start, drag.origin, e.doc, e.shift);
      box.rotation = normalizeAngle(snap && !e.shift ? snapAngle(box.rotation) : box.rotation);
      return { box, guides: [] };
    }
    if (drag.kind === 'move') {
      const box = applyMove(start, drag.origin, e.doc, e.shift);
      if (!snap || (box.cx === start.cx && box.cy === start.cy)) return { box, guides: [] };
      return snapMove(start, box, this.#snapTargets(), zoom, e.shift);
    }
    const point = { x: e.doc.x + drag.offset.x, y: e.doc.y + drag.offset.y };
    const linked = ctx.options.transformLinked ?? true;
    const lock = drag.handle.length === 2 ? linked !== e.shift : e.shift;
    const opts = { alt: e.alt, shift: lock, aspect: Math.abs(start.width / start.height) };
    const box = applyScale(start, drag.handle, point, opts);
    if (
      !snap ||
      (Math.abs(box.width - start.width) < 1e-7 && Math.abs(box.height - start.height) < 1e-7)
    )
      return { box, guides: [] };
    return snapScale(start, box, drag.handle, opts, this.#snapTargets(), zoom);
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

function dragLabel(drag: Drag, box: TransformBox) {
  const fmt = (n: number) => Math.round(n * 100) / 100;
  switch (drag.kind) {
    case 'move':
      return `ΔX ${fmt(box.cx - drag.start.cx)}  ΔY ${fmt(box.cy - drag.start.cy)} px`;
    case 'rotate':
      return `${fmt((box.rotation * 180) / Math.PI)}°`;
    case 'scale':
      return `W ${fmt(Math.abs(box.width))}  H ${fmt(Math.abs(box.height))} px`;
  }
}
