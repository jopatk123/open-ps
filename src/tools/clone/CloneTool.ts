import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import type { Layer } from '../../document/Layer';
import { blendCloneCoverage } from '../../document/ops/blendCoverage';
import { cloneBlock, layerRect } from '../../document/ops/floatPixels';
import type { Selection } from '../../document/Selection';
import { readPixels, type PixelBlock } from '../../document/surface';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import { CoverageMap } from '../brush/CoverageMap';
import { brushRadius } from '../brush/dab';
import { walkStroke } from '../brush/walkStroke';
import type { Tool, ToolContext, ToolOptionsSnapshot, ToolPointerEvent } from '../Tool';

interface Stroke {
  layer: Layer;
  revision: number;
  selection: Selection | null;
  bounds: Rect;
  options: ToolOptionsSnapshot['clone'];
  snapshot: PixelBlock;
  offset: Point;
  coverage: CoverageMap;
  last: Point;
  carry: number;
  size: number;
}

export class CloneTool implements Tool {
  readonly id = 'clone' as const;
  #stroke: Stroke | null = null;
  #source: Point | null = null;
  #alignedOffset: Point | null = null;

  cursor(ctx: ToolContext): string {
    return ctx.altDown ? 'crosshair' : 'none';
  }

  busy(): boolean {
    return this.#stroke !== null;
  }

  deactivate(ctx: ToolContext): void {
    this.#stroke = null;
    ctx.setLivePaint(null);
    ctx.requestRender();
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.alt) {
      this.#source = { ...e.doc };
      this.#alignedOffset = null;
      ctx.requestOverlay();
      return;
    }
    const source = this.#source;
    if (!source) return;
    const { activeLayer: layer, width, height, selection, history } = ctx.doc;
    if (!layer) return;
    const hit = intersectRect(layerRect(layer), { x: 0, y: 0, width, height });
    const bounds = hit && selection ? intersectRect(hit, selection.bounds) : hit;
    if (!bounds) return;
    const aligned = ctx.options.clone.aligned;
    const offset = aligned && this.#alignedOffset ? { ...this.#alignedOffset } : sub(source, e.doc);
    if (aligned) this.#alignedOffset = { ...offset };
    const stroke: Stroke = {
      layer,
      revision: history.revision,
      selection,
      bounds,
      options: { ...ctx.options.clone },
      snapshot: readPixels(layer.surface, {
        x: 0,
        y: 0,
        width: layer.surface.width,
        height: layer.surface.height,
      }),
      offset,
      coverage: new CoverageMap(),
      last: e.doc,
      carry: 0,
      size: ctx.options.clone.size,
    };
    stamp(stroke, e.doc);
    if (layer.isText) {
      const patch = strokePatch(stroke, ctx);
      if (patch && ctx.ensureRasterized(() => ctx.execute(patch))) ctx.execute(patch);
      return;
    }
    this.#stroke = stroke;
    publish(stroke, ctx);
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const stroke = this.#stroke;
    if (!stroke) return;
    if (!isCurrent(stroke, ctx)) {
      this.deactivate(ctx);
      return;
    }
    for (const point of e.coalesced) walkStroke(stroke, point, (at) => stamp(stroke, at));
    walkStroke(stroke, e.doc, (at) => stamp(stroke, at));
    publish(stroke, ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const stroke = this.#stroke;
    this.deactivate(ctx);
    if (!stroke || !isCurrent(stroke, ctx)) return;
    walkStroke(stroke, e.doc, (at) => stamp(stroke, at));
    if (stroke.carry > 0) stamp(stroke, e.doc);
    const patch = strokePatch(stroke, ctx);
    if (patch) ctx.execute(patch);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.code !== 'BracketLeft' && e.code !== 'BracketRight') return false;
    const dir = e.code === 'BracketRight' ? 1 : -1;
    if (e.shiftKey) ctx.adjustBrush(0, dir * 5);
    else ctx.adjustBrush(dir * (ctx.options.clone.size < 10 ? 1 : 5), 0);
    ctx.requestOverlay();
    return true;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    if (ctx.altDown || !ctx.hover) return;
    const radius = brushRadius(this.#stroke?.options.size ?? ctx.options.clone.size);
    const c = ctx.viewport.toScreen(ctx.hover);
    const r = radius * ctx.viewport.zoom;
    g.save();
    g.setTransform(ctx.viewport.dpr, 0, 0, ctx.viewport.dpr, 0, 0);
    g.beginPath();
    g.arc(c.x, c.y, Math.max(0.5, r), 0, Math.PI * 2);
    g.strokeStyle = '#000000';
    g.lineWidth = 1;
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.setLineDash([2, 2]);
    g.stroke();
    g.restore();
  }
}

function isCurrent(stroke: Stroke, ctx: ToolContext): boolean {
  return ctx.doc.activeLayer === stroke.layer && ctx.doc.history.revision === stroke.revision;
}

function stamp(stroke: Stroke, at: Point): void {
  stroke.coverage.stamp(at, stroke.options, stroke.bounds, stroke.selection);
}

function publish(stroke: Stroke, ctx: ToolContext): void {
  const { coverage, layer, snapshot, offset, options } = stroke;
  if (!coverage.rect || !coverage.painted) return;
  ctx.setLivePaint({
    type: 'clone',
    layerId: layer.id,
    rect: coverage.painted,
    coverageRect: coverage.rect,
    coverage: coverage.data,
    source: snapshot,
    sourceOrigin: { x: layer.x, y: layer.y },
    offset,
    opacity: options.opacity / 100,
  });
  ctx.requestRender();
}

function strokePatch(
  { layer, coverage, snapshot, offset, options }: Stroke,
  ctx: ToolContext,
): PixelPatchCommand | null {
  const rect = coverage.painted;
  if (!rect || !coverage.rect) return null;
  const before = readPixels(layer.surface, { ...rect, x: rect.x - layer.x, y: rect.y - layer.y });
  const after = cloneBlock(before);
  blendCloneCoverage(
    after,
    rect,
    coverage.data,
    coverage.rect,
    snapshot,
    { x: layer.x, y: layer.y },
    offset,
    options.opacity / 100,
  );
  if (after.data.every((channel, i) => channel === before.data[i])) return null;
  return new PixelPatchCommand({
    layerId: layer.id,
    rect,
    before,
    after,
    label: ctx.historyLabel('clone'),
  });
}

function sub(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}
