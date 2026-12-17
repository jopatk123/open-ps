import { sampleCursor } from '../cursors';
import { TiledCoverage } from '../brush/TiledCoverage';
import type { Document } from '../../document/Document';
import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import type { Layer } from '../../document/Layer';
import { blendCloneCoverage } from '../../document/ops/blendCoverage';
import { cloneBlock, layerRect } from '../../document/ops/floatPixels';
import type { Selection } from '../../document/Selection';
import { readPixels, type PixelBlock } from '../../document/surface';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import type { CoverageMap } from '../brush/CoverageMap';
import { brushRadius } from '../brush/dab';
import { walkStroke } from '../brush/walkStroke';
import type { Tool, ToolContext, ToolOptionsSnapshot, ToolPointerEvent } from '../Tool';

interface Sample {
  source: Point;
  alignedOffset: Point | null;
}

interface Stroke {
  sample: Sample;
  layer: Layer;
  revision: number;
  selection: Selection | null;
  bounds: Rect;
  options: ToolOptionsSnapshot['clone'];
  snapshot: PixelBlock;
  offset: Point;
  coverage: TiledCoverage;
  last: Point;
  carry: number;
  size: number;
}

export class CloneTool implements Tool {
  readonly id = 'clone' as const;
  #stroke: Stroke | null = null;
  readonly #samples = new WeakMap<Document, Sample>();

  cursor(ctx: ToolContext): string {
    return ctx.altDown ? sampleCursor : 'none';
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
      this.#samples.set(ctx.doc, { source: pixelAt(e.doc), alignedOffset: null });
      ctx.requestOverlay();
      return;
    }
    const sample = this.#samples.get(ctx.doc);
    if (!sample || ctx.options.clone.opacity === 0) return;
    const { activeLayer: layer, width, height, selection, history } = ctx.doc;
    if (!layer || layer.adjustment || layer.locked) return;
    const hit = intersectRect(layerRect(layer), { x: 0, y: 0, width, height });
    const bounds = hit && selection ? intersectRect(hit, selection.bounds) : hit;
    if (!bounds) return;
    const dest = pixelAt(e.doc);
    const offset = (ctx.options.clone.aligned ? sample.alignedOffset : null) ?? {
      x: sample.source.x - dest.x,
      y: sample.source.y - dest.y,
    };
    const stroke: Stroke = {
      sample,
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
      coverage: new TiledCoverage(),
      last: e.doc,
      carry: 0,
      size: ctx.options.clone.size,
    };
    stamp(stroke, e.doc);
    if (layer.isText) {
      const patch = strokePatch(stroke, ctx);
      if (!patch) return;
      const apply = () => {
        ctx.execute(patch);
        rememberAlignment(stroke);
      };
      if (ctx.ensureRasterized(apply)) apply();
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
    this.#finishStroke(ctx, e.doc);
  }

  pointerCancel(ctx: ToolContext): void {
    this.#finishStroke(ctx, null);
  }

  #finishStroke(ctx: ToolContext, point: Point | null): void {
    const stroke = this.#stroke;
    this.deactivate(ctx);
    if (!stroke || !isCurrent(stroke, ctx)) return;
    if (point) {
      walkStroke(stroke, point, (at) => stamp(stroke, at));
      if (stroke.carry > 0) stamp(stroke, point);
    } else if (stroke.carry > 0) {
      stamp(stroke, stroke.last);
    }
    if (!stroke.coverage.tiles.size) return;
    const patch = strokePatch(stroke, ctx);
    if (patch) ctx.execute(patch);
    rememberAlignment(stroke);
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
  coverage.publish(ctx, (coverage) => {
    return {
      type: 'clone',
      layerId: layer.id,
      rect: coverage.painted,
      coverageRect: coverage.rect,
      coverage: coverage.data,
      source: snapshot,
      sourceOrigin: { x: layer.x, y: layer.y },
      offset,
      opacity: options.opacity / 100,
    };
  });
}

function strokePatch(stroke: Stroke, ctx: ToolContext) {
  return stroke.coverage.command((coverage) => tilePatch(stroke, coverage, ctx));
}
function tilePatch(stroke: Stroke, coverage: CoverageMap, ctx: ToolContext) {
  const { layer, snapshot, offset, options } = stroke;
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

function rememberAlignment({ sample, options, offset }: Stroke): void {
  sample.alignedOffset = options.aligned ? offset : null;
}

function pixelAt(point: Point): Point {
  return { x: Math.floor(point.x), y: Math.floor(point.y) };
}
