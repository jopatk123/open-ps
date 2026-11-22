import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import type { Layer } from '../../document/Layer';
import { cloneBlock, layerRect } from '../../document/ops/floatPixels';
import type { Selection } from '../../document/Selection';
import { readPixels } from '../../document/surface';
import type { RGBA } from '../../lib/color';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import type { Tool, ToolContext, ToolOptionsSnapshot, ToolPointerEvent } from '../Tool';
import { blendCoverage } from '../../document/ops/blendCoverage';
import { CoverageMap } from './CoverageMap';
import { brushRadius, brushSpacing } from './dab';

interface Stroke {
  layer: Layer;
  revision: number;
  selection: Selection | null;
  bounds: Rect;
  options: ToolOptionsSnapshot['brush'];
  color: RGBA;
  coverage: CoverageMap;
  last: Point;
  carry: number;
}

export class BrushTool implements Tool {
  readonly id = 'brush' as const;
  #stroke: Stroke | null = null;

  cursor(): string {
    return 'none';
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
    const { activeLayer: layer, width, height, selection, history } = ctx.doc;
    if (!layer) return;
    const hit = intersectRect(layerRect(layer), { x: 0, y: 0, width, height });
    const bounds = hit && selection ? intersectRect(hit, selection.bounds) : hit;
    if (!bounds) return;
    const stroke: Stroke = {
      layer,
      revision: history.revision,
      selection,
      bounds,
      options: { ...ctx.options.brush },
      color: { ...ctx.foreground },
      coverage: new CoverageMap(),
      last: e.doc,
      carry: 0,
    };
    stamp(stroke, e.doc);
    if (layer.isText) {
      // 确认会结束当前手势，只提交确实改变像素的首个盖印。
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
    for (const point of e.coalesced) walk(stroke, point);
    walk(stroke, e.doc);
    publish(stroke, ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const stroke = this.#stroke;
    this.deactivate(ctx);
    if (!stroke || !isCurrent(stroke, ctx)) return;
    walk(stroke, e.doc);
    if (stroke.carry > 0) stamp(stroke, e.doc);
    const patch = strokePatch(stroke, ctx);
    if (patch) ctx.execute(patch);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.code !== 'BracketLeft' && e.code !== 'BracketRight') return false;
    const dir = e.code === 'BracketRight' ? 1 : -1;
    if (e.shiftKey) ctx.adjustBrush(0, dir * 5);
    else ctx.adjustBrush(dir * (ctx.options.brush.size < 10 ? 1 : 5), 0);
    ctx.requestOverlay();
    return true;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    if (!ctx.hover) return;
    const radius = brushRadius(this.#stroke?.options.size ?? ctx.options.brush.size);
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

function walk(stroke: Stroke, to: Point): void {
  const from = stroke.last;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return;
  const spacing = brushSpacing(stroke.options.size);
  let step = spacing - stroke.carry;
  for (; step <= distance; step += spacing) {
    const t = step / distance;
    stamp(stroke, { x: from.x + dx * t, y: from.y + dy * t });
  }
  stroke.carry = distance - (step - spacing);
  stroke.last = to;
}

function stamp(stroke: Stroke, at: Point): void {
  stroke.coverage.stamp(at, stroke.options, stroke.bounds, stroke.selection);
}

function publish(stroke: Stroke, ctx: ToolContext): void {
  const { coverage, layer, color, options } = stroke;
  if (!coverage.rect || !coverage.painted) return;
  ctx.setLivePaint({
    type: 'brush',
    layerId: layer.id,
    rect: coverage.painted,
    coverageRect: coverage.rect,
    coverage: coverage.data,
    color,
    opacity: options.opacity / 100,
  });
  ctx.requestRender();
}

function strokePatch(
  { layer, coverage, color, options }: Stroke,
  ctx: ToolContext,
): PixelPatchCommand | null {
  const rect = coverage.painted;
  if (!rect || !coverage.rect) return null;
  const before = readPixels(layer.surface, { ...rect, x: rect.x - layer.x, y: rect.y - layer.y });
  const after = cloneBlock(before);
  blendCoverage(after, rect, coverage.data, coverage.rect, color, options.opacity / 100);
  if (after.data.every((channel, i) => channel === before.data[i])) return null;
  return new PixelPatchCommand({
    layerId: layer.id,
    rect,
    before,
    after,
    label: ctx.historyLabel('brush'),
  });
}
