import { scatterPoint } from './tip';
import { TiledCoverage } from './TiledCoverage';
import { pressureOptions } from './options';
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
  index: number;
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
  pressure: number;
  raw: Point;
  pen: boolean;
}

export class BrushTool implements Tool {
  readonly id: 'brush' | 'eraser';
  constructor(id: 'brush' | 'eraser' = 'brush') {
    this.id = id;
  }
  #precise = false;
  #stroke: Stroke | null = null;
  #spray?: ReturnType<typeof setInterval>;
  #anchors = new WeakMap<Layer, { point: Point; mask: boolean; revision: number }>();

  cursor(): string {
    return 'none';
  }

  busy(): boolean {
    return this.#stroke !== null;
  }

  deactivate(ctx: ToolContext): void {
    clearInterval(this.#spray);
    this.#stroke = null;
    ctx.setLivePaint(null);
    ctx.requestRender();
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    const { activeLayer: layer, width, height, selection, history } = ctx.doc;
    if (!layer || layer.locked) return;
    const editingMask = isEditingMask(ctx.doc) && (!!layer.mask || !!layer.adjustment);
    if (layer.adjustment && !editingMask) return;
    const hit = intersectRect(layerRect(layer), { x: 0, y: 0, width, height });
    const bounds = hit && selection ? intersectRect(hit, selection.bounds) : hit;
    if (!bounds) return;
    const anchor = e.shift ? this.#anchors.get(layer) : null;
    const start =
      anchor && anchor.mask === editingMask && anchor.revision === history.revision
        ? anchor.point
        : e.doc;
    const stroke: Stroke = {
      index: 0,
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
      last: start,
      raw: e.doc,
      pressure: e.pen ? e.pressure : 1,
      pen: !!e.pen,
      carry: 0,
      size: ctx.options.brush.size,
      editingMask,
    };
    stamp(stroke, start);
    if (start !== e.doc) advance(stroke, e.doc, stroke.pressure, false);
    if (layer.isText && !editingMask) {
      const patch = strokePatch(stroke, ctx);
      if (patch && ctx.ensureRasterized(() => ctx.execute(patch))) ctx.execute(patch);
      return;
    }
    this.#stroke = stroke;
    if (stroke.options.airbrush) {
      this.#spray = setInterval(() => {
        if (!isCurrent(stroke, ctx)) {
          this.deactivate(ctx);
          return;
        }
        stamp(stroke, stroke.last);
        stroke.carry = 0;
        publish(stroke, ctx);
      }, 50);
    }
    publish(stroke, ctx);
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const stroke = this.#stroke;
    if (!stroke) return;
    if (!isCurrent(stroke, ctx)) {
      this.deactivate(ctx);
      return;
    }
    for (const point of e.coalesced) advance(stroke, point, point.pressure ?? e.pressure, true);
    advance(stroke, e.doc, e.pressure, true);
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
    advance(stroke, point ?? stroke.raw, stroke.pressure, false);
    if (stroke.carry > 1e-6) stamp(stroke, stroke.last);
    const patch = strokePatch(stroke, ctx);
    if (patch) {
      ctx.execute(patch);
      this.#anchors.set(stroke.layer, {
        point: stroke.last,
        mask: stroke.editingMask,
        revision: ctx.doc.history.revision,
      });
    }
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    if (e.altKey || e.ctrlKey || e.metaKey) return false;
    if (e.code === 'CapsLock') {
      if (!e.repeat) this.#precise = !this.#precise;
      ctx.requestOverlay();
      return true;
    }
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (digit && ctx.setBrushPercent) {
      ctx.setBrushPercent(e.shiftKey ? 'flow' : 'opacity', (Number(digit[1]) || 10) * 10);
      return true;
    }
    if (e.code !== 'BracketLeft' && e.code !== 'BracketRight') return false;
    const dir = e.code === 'BracketRight' ? 1 : -1;
    if (e.shiftKey) ctx.adjustBrush(0, dir * 5);
    else ctx.adjustBrush(dir * (ctx.options.brush.size < 10 ? 1 : 5), 0);
    ctx.requestOverlay();
    return true;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    if (!ctx.hover) return;
    const b = this.#stroke?.options ?? ctx.options.brush;
    const radius = brushRadius(
      this.#stroke ? pressureOptions(b, this.#stroke.pressure).size : b.size,
    );
    const c = ctx.viewport.toScreen(ctx.hover);
    const r = radius * ctx.viewport.zoom;
    g.save();
    g.setTransform(ctx.viewport.dpr, 0, 0, ctx.viewport.dpr, 0, 0);
    g.beginPath();
    if (this.#precise && !ctx.adjustingBrush) {
      g.moveTo(c.x - 8, c.y);
      g.lineTo(c.x + 8, c.y);
      g.moveTo(c.x, c.y - 8);
      g.lineTo(c.x, c.y + 8);
    } else if (radius === 0.5 && ctx.viewport.zoom >= 4) {
      const p = ctx.viewport.toScreen({ x: Math.floor(ctx.hover.x), y: Math.floor(ctx.hover.y) });
      g.rect(p.x, p.y, 2 * r, 2 * r);
    } else {
      g.ellipse(
        c.x,
        c.y,
        Math.max(0.5, r),
        Math.max(0.5, (r * b.roundness) / 100),
        (b.angle * Math.PI) / 180,
        0,
        Math.PI * 2,
      );
    }
    if (ctx.adjustingBrush) {
      const gradient = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, Math.max(0.5, r));
      gradient.addColorStop(b.hardness / 100, '#ec363678');
      gradient.addColorStop(1, '#ec363600');
      g.fillStyle = gradient;
      g.fill();
      const x = Math.min(ctx.viewport.cssWidth - 144, c.x + 14),
        y = Math.max(2, c.y - 32);
      g.fillStyle = '#202020dc';
      g.fillRect(x, y, 140, 24);
      g.fillStyle = '#fff';
      g.font = '12px sans-serif';
      g.fillText(b.size + ' px   硬度 ' + b.hardness + '%', x + 8, y + 16);
    }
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

function advance(stroke: Stroke, point: Point, pressure: number, smooth: boolean) {
  if (smooth && point.x === stroke.raw.x && point.y === stroke.raw.y) {
    if (stroke.pen) stroke.pressure = pressure;
    return;
  }
  stroke.raw = point;
  const from = stroke.last;
  const dx = point.x - from.x,
    dy = point.y - from.y;
  const weight = smooth ? stroke.options.smoothing / 100 : 0;
  const lag = Math.min(0.92 * weight, (24 * weight) / (Math.hypot(dx, dy) || 1));
  const to = { x: point.x - dx * lag, y: point.y - dy * lag };
  const next = stroke.pen ? pressure : 1;
  stroke.size = pressureOptions(stroke.options, Math.min(stroke.pressure, next)).size;
  walkStroke(
    stroke,
    to,
    (at, t) => stamp(stroke, at, stroke.pressure + (next - stroke.pressure) * t),
    stroke.options.spacing,
  );
  stroke.pressure = next;
}

function stamp(stroke: Stroke, at: Point, pressure = stroke.pressure): void {
  const options = pressureOptions(stroke.options, pressure);
  const pos = scatterPoint(at, options.size, options.scatter, stroke.index);
  stroke.index++;
  stroke.coverage.stamp(pos, options, stroke.bounds, stroke.selection);
}

function publish(stroke: Stroke, ctx: ToolContext): void {
  const { layer, color, options, editingMask } = stroke;
  let coverage = stroke.coverage;
  if (stroke.carry > 1e-6 || stroke.last.x !== stroke.raw.x || stroke.last.y !== stroke.raw.y) {
    coverage = coverage.fork();
    const tail = { ...stroke, coverage };
    advance(tail, stroke.raw, stroke.pressure, false);
    if (tail.carry > 1e-6) stamp(tail, tail.last);
    stroke.coverage.changed = true;
  }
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
        mode: options.mode,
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
    options.mode,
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
  if ((!layer.mask && !layer.adjustment) || !coverage.rect) return null;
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
  if (!layer.mask) return new Uint8Array(rect.width * rect.height).fill(255);
  const mask = layer.mask;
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
