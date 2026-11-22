import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import { cloneBlock } from '../../document/ops/floatPixels';
import { readPixels, writePixels } from '../../document/surface';
import { intersectRect, type Point } from '../../lib/geometry';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import { blendCoverage } from './blendCoverage';
import { CoverageMap } from './CoverageMap';
import { brushRadius, brushSpacing } from './dab';

export class BrushTool implements Tool {
  readonly id = 'brush' as const;
  #stroke: CoverageMap | null = null;
  #last: Point | null = null;
  #carry = 0;
  #hover: Point | null = null;

  cursor(): string {
    return 'none';
  }

  busy(): boolean {
    return this.#stroke !== null;
  }

  deactivate(ctx: ToolContext): void {
    this.#stroke = null;
    this.#last = null;
    ctx.setLivePaint(null);
    ctx.requestRender();
  }

  pointerHover(e: ToolPointerEvent, ctx: ToolContext): void {
    this.#hover = { ...e.doc };
    ctx.requestOverlay();
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    this.#stroke = new CoverageMap();
    this.#last = { ...e.doc };
    this.#carry = 0;
    this.#hover = { ...e.doc };
    stamp(this.#stroke, e.doc, ctx);
    publish(this.#stroke, ctx);
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    this.#hover = { ...e.doc };
    const stroke = this.#stroke;
    if (!stroke || !this.#last) {
      ctx.requestOverlay();
      return;
    }
    const points = e.coalesced.length > 0 ? [...e.coalesced, e.doc] : [e.doc];
    for (const p of points) {
      this.#walk(p, ctx, stroke);
    }
    publish(stroke, ctx);
  }

  pointerUp(_e: ToolPointerEvent, ctx: ToolContext): void {
    const stroke = this.#stroke;
    this.#stroke = null;
    this.#last = null;
    ctx.setLivePaint(null);
    if (!stroke?.rect) {
      ctx.requestRender();
      return;
    }
    commitStroke(stroke, ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.code !== 'BracketLeft' && e.code !== 'BracketRight') return false;
    const dir = e.code === 'BracketRight' ? 1 : -1;
    if (e.shiftKey) ctx.adjustBrush(0, dir * 5);
    else ctx.adjustBrush(dir * sizeStep(ctx.options.brush.size), 0);
    ctx.requestOverlay();
    return true;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    const p = this.#hover ?? ctx.hover;
    if (!p || ctx.altDown) return;
    const radius = brushRadius(ctx.options.brush.size);
    const c = ctx.viewport.toScreen(p);
    const r = radius * ctx.viewport.zoom;
    g.save();
    g.setTransform(ctx.viewport.dpr, 0, 0, ctx.viewport.dpr, 0, 0);
    g.beginPath();
    g.arc(c.x, c.y, Math.max(0.5, r), 0, Math.PI * 2);
    g.strokeStyle = '#000000';
    g.lineWidth = 1;
    g.stroke();
    g.beginPath();
    g.arc(c.x, c.y, Math.max(0.5, r), 0, Math.PI * 2);
    g.strokeStyle = '#ffffff';
    g.setLineDash([2, 2]);
    g.stroke();
    g.restore();
  }

  #walk(to: Point, ctx: ToolContext, stroke: CoverageMap): void {
    const from = this.#last;
    if (!from) return;
    let x = from.x;
    let y = from.y;
    let dx = to.x - x;
    let dy = to.y - y;
    let dist = Math.hypot(dx, dy);
    if (dist === 0) return;
    const spacing = brushSpacing(ctx.options.brush.size);
    let remain = this.#carry;
    while (dist > 0 && remain + dist >= spacing) {
      const t = (spacing - remain) / dist;
      x += dx * t;
      y += dy * t;
      stamp(stroke, { x, y }, ctx);
      remain = 0;
      dx = to.x - x;
      dy = to.y - y;
      dist = Math.hypot(dx, dy);
    }
    this.#carry = remain + dist;
    this.#last = { ...to };
  }
}

function sizeStep(size: number): number {
  return size < 10 ? 1 : 5;
}

function stamp(stroke: CoverageMap, at: Point, ctx: ToolContext): void {
  stroke.stamp(
    at.x,
    at.y,
    ctx.options.brush.size,
    ctx.options.brush.hardness,
    ctx.doc.width,
    ctx.doc.height,
    ctx.doc.selection,
  );
}

function publish(stroke: CoverageMap, ctx: ToolContext): void {
  const layer = ctx.doc.activeLayer;
  if (!layer || !stroke.rect) return;
  ctx.setLivePaint({
    type: 'brush',
    layerId: layer.id,
    rect: stroke.rect,
    coverage: stroke.data,
    color: ctx.foreground,
    opacity: ctx.options.brush.opacity / 100,
  });
  ctx.requestRender();
}

function commitStroke(stroke: CoverageMap, ctx: ToolContext): void {
  const layer = ctx.doc.activeLayer;
  const rect = stroke.rect;
  if (!layer || !rect) {
    ctx.requestRender();
    return;
  }
  const hit = intersectRect(rect, {
    x: layer.x,
    y: layer.y,
    width: layer.surface.width,
    height: layer.surface.height,
  });
  if (!hit) {
    ctx.requestRender();
    return;
  }
  const local = { x: hit.x - layer.x, y: hit.y - layer.y, width: hit.width, height: hit.height };
  const before = cloneBlock(readPixels(layer.surface, local));
  const after = cloneBlock(before);
  blendCoverage(after, hit, stroke.data, rect, ctx.foreground, ctx.options.brush.opacity / 100);
  writePixels(layer.surface, after, local.x, local.y);
  ctx.commit(
    new PixelPatchCommand({
      layerId: layer.id,
      rect: hit,
      before,
      after,
      label: ctx.historyLabel('brush'),
    }),
  );
}
