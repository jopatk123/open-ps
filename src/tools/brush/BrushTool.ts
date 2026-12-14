import { TiledCoverage } from '../brush/TiledCoverage';
import { MaskPatchCommand } from '../../document/history/commands/MaskPatchCommand';
import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import type { Layer } from '../../document/Layer';
import { isEditingMask } from '../../document/maskSession';
import { cloneBlock, layerRect } from '../../document/ops/floatPixels';
import { blendMaskCoverage } from '../../document/ops/layerMask';
import type { Selection } from '../../document/Selection';
import { readPixels } from '../../document/surface';
import type { RGBA } from '../../lib/color';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import type { Tool, ToolContext, ToolOptionsSnapshot, ToolPointerEvent } from '../Tool';
import { blendCoverage } from '../../document/ops/blendCoverage';
import type { CoverageMap } from './CoverageMap';
import { brushRadius } from './dab';
import { walkStroke } from './walkStroke';

interface Stroke {
  erase: boolean;
  layer: Layer;
  revision: number;
  selection: Selection | null;
  bounds: Rect;
  options: ToolOptionsSnapshot['brush'];
  color: RGBA;
  coverage: TiledCoverage;
  last: Point;
  carry: number;
  size: number;
  editingMask: boolean;
}

export class BrushTool implements Tool {
  readonly id: 'brush' | 'eraser';
  constructor(id: 'brush' | 'eraser' = 'brush') {
    this.id = id;
  }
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
    if (!layer || layer.locked) return;
    const editingMask = isEditingMask(ctx.doc) && !!layer.mask;
    const hit = intersectRect(layerRect(layer), { x: 0, y: 0, width, height });
    const bounds = hit && selection ? intersectRect(hit, selection.bounds) : hit;
    if (!bounds) return;
    const stroke: Stroke = {
      erase: this.id === 'eraser',
      layer,
      revision: history.revision,
      selection,
      bounds,
      options: {
        ...ctx.options.brush,
        maskMode: this.id === 'eraser' ? 'hide' : ctx.options.brush.maskMode,
      },
      color: { ...ctx.foreground },
      coverage: new TiledCoverage(),
      last: e.doc,
      carry: 0,
      size: ctx.options.brush.size,
      editingMask,
    };
    stamp(stroke, e.doc);
    if (layer.isText && !editingMask) {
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
  return (
    ctx.doc.activeLayer === stroke.layer &&
    ctx.doc.history.revision === stroke.revision &&
    !stroke.layer.locked &&
    isEditingMask(ctx.doc) === stroke.editingMask
  );
}

function stamp(stroke: Stroke, at: Point): void {
  stroke.coverage.stamp(at, stroke.options, stroke.bounds, stroke.selection);
}

function publish(stroke: Stroke, ctx: ToolContext): void {
  const { coverage, layer, color, options, editingMask } = stroke;
  coverage.publish(ctx, (coverage) => {
    if (editingMask) {
      return {
        type: 'maskBrush',
        layerId: layer.id,
        rect: coverage.painted,
        coverageRect: coverage.rect,
        coverage: coverage.data,
        hide: options.maskMode === 'hide',
        opacity: options.opacity / 100,
      };
    } else {
      return {
        type: 'brush',
        erase: stroke.erase,
        layerId: layer.id,
        rect: coverage.painted,
        coverageRect: coverage.rect,
        coverage: coverage.data,
        color,
        opacity: options.opacity / 100,
      };
    }
  });
}

function strokePatch(stroke: Stroke, ctx: ToolContext) {
  return stroke.coverage.command((coverage) => tilePatch(stroke, coverage, ctx));
}
function tilePatch(stroke: Stroke, coverage: CoverageMap, ctx: ToolContext) {
  const { layer, color, options, editingMask } = stroke;
  const rect = coverage.painted;
  if (!rect || !coverage.rect) return null;
  if (editingMask) return maskStrokePatch(layer, coverage, rect, options, ctx);
  const before = readPixels(layer.surface, { ...rect, x: rect.x - layer.x, y: rect.y - layer.y });
  const after = cloneBlock(before);
  blendCoverage(
    after,
    rect,
    coverage.data,
    coverage.rect,
    color,
    options.opacity / 100,
    stroke.erase,
  );
  if (after.data.every((channel, i) => channel === before.data[i])) return null;
  return new PixelPatchCommand({
    layerId: layer.id,
    rect,
    before,
    after,
    label: ctx.historyLabel(stroke.erase ? 'eraser' : 'brush'),
  });
}

function maskStrokePatch(
  layer: Layer,
  coverage: CoverageMap,
  rect: Rect,
  options: ToolOptionsSnapshot['brush'],
  ctx: ToolContext,
): MaskPatchCommand | null {
  if (!layer.mask || !coverage.rect) return null;
  const before = readMaskRect(layer, rect);
  const after = new Uint8Array(before);
  blendMaskCoverage(
    after,
    rect,
    coverage.data,
    coverage.rect,
    options.maskMode === 'hide' ? 0 : 255,
    options.opacity / 100,
  );
  if (after.every((value, i) => value === before[i])) return null;
  return new MaskPatchCommand({
    layerId: layer.id,
    rect,
    before,
    after,
    label: ctx.historyLabel('maskBrush'),
  });
}

function readMaskRect(layer: Layer, rect: Rect): Uint8Array {
  const mask = layer.mask!;
  const w = layer.surface.width;
  const out = new Uint8Array(rect.width * rect.height);
  const localX = rect.x - layer.x;
  const localY = rect.y - layer.y;
  for (let y = 0; y < rect.height; y++) {
    const start = (localY + y) * w + localX;
    out.set(mask.subarray(start, start + rect.width), y * rect.width);
  }
  return out;
}
