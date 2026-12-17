import { moveCursor } from '../cursors';
import { CompositeCommand } from '../../document/history/Command';
import { PixelPatchCommand } from '../../document/history/commands/PixelPatchCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../../document/history/commands/SetLayerPropsCommand';
import { SetSelectionCommand } from '../../document/history/commands/SetSelectionCommand';
import { expandGroup, focusedGroupId } from '../../document/groupSession';
import { selectedLayerIds } from '../../document/layerSelection';
import { groupOfLayer, isEffectivelyVisible } from '../../document/ops/layerGroups';
import { layerLocked } from '../../document/ops/layerLock';
import type { Layer } from '../../document/Layer';
import {
  cloneBlock,
  fadeBySelection,
  extractSelectionSprite,
  layerRect,
  moveUnionRect,
  stampSprite,
} from '../../document/ops/floatPixels';
import type { Selection } from '../../document/Selection';
import { readPixels, type PixelBlock } from '../../document/surface';
import { unionRect, type Point, type Rect } from '../../lib/geometry';
import type { Tool, ToolContext, ToolPointerEvent } from '../Tool';
import type { GroupId } from '../../lib/id';
import { layersContentBounds, spriteContentBounds } from './contentBounds';
import { hitTestLayer } from './hitTestLayer';
import { drawSnapGuides } from './snapGuides';
import { snapOffsetToCanvas, snapThreshold, type SnapEdge, type SnapResult } from './snapToCanvas';

type Drag = {
  layer: Layer;
  layers: Layer[];
  origin: Point;
  revision: number;
  groupId: GroupId | null;
  previewOffset: Point | null;
  snapEdges: SnapEdge[];
  contentRect?: Rect | null;
  floating: { selection: Selection; rect: Rect; pixels: PixelBlock } | null;
};

export type MoveDrag = Pick<Drag, 'layer' | 'layers' | 'origin' | 'groupId' | 'floating'>;

export class MoveTool implements Tool {
  readonly id = 'move' as const;
  #drag: Drag | null = null;

  cursor(ctx: ToolContext): string {
    if (this.#drag) return 'grabbing';
    if (ctx.options.move.autoSelect && !ctx.doc.selection) {
      // 没有锁定层时，悬停无需读取各层像素。
      if (
        ctx.hover &&
        ctx.doc.layers.some(layerLocked) &&
        layerLocked(hitTestLayer(ctx.doc, ctx.hover))
      )
        return 'not-allowed';
    } else {
      const layers = movingLayers(ctx);
      if (!layers.length || layers.some(layerLocked)) return 'not-allowed';
    }
    return moveCursor;
  }

  busy(): boolean {
    return this.#drag !== null;
  }

  deactivate(ctx: ToolContext): void {
    this.#drag = null;
    ctx.setLivePaint(null);
    ctx.requestRender();
  }

  currentDrag(ctx: ToolContext): MoveDrag | null {
    const drag = this.#drag;
    return drag && isCurrent(drag, ctx) ? drag : null;
  }

  pointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (ctx.options.move.autoSelect && !ctx.doc.selection) {
      const hit = hitTestLayer(ctx.doc, e.doc);
      if (!hit) return;
      const group = groupOfLayer(ctx.doc.groups, hit.id);
      if (group) expandGroup(ctx.doc, group.id);
      ctx.selectLayer(hit.id);
    }
    this.#drag = beginDrag(e.doc, ctx);
  }

  pointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    if (!drag) return;
    if (!isCurrent(drag, ctx)) {
      this.deactivate(ctx);
      return;
    }
    const snapped = snappedOffset(drag, e.doc, ctx);
    drag.previewOffset = snapped.offset;
    drag.snapEdges = snapped.edges;
    previewDrag(drag, snapped.offset, ctx);
  }

  pointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
    const drag = this.#drag;
    this.deactivate(ctx);
    if (!drag || !isCurrent(drag, ctx)) return;
    const offset = snappedOffset(drag, e.doc, ctx).offset;
    if (offset.x === 0 && offset.y === 0) return;
    const commit = () => commitDrag(drag, offset, ctx);
    if (!drag.floating || ctx.ensureRasterized(commit)) commit();
  }

  pointerCancel(ctx: ToolContext): void {
    const drag = this.#drag;
    this.deactivate(ctx);
    if (!drag?.previewOffset || !isCurrent(drag, ctx)) return;
    if (drag.floating && drag.layer.isText) return;
    commitDrag(drag, drag.previewOffset, ctx);
  }

  keyDown(e: KeyboardEvent, ctx: ToolContext): boolean {
    const step = e.shiftKey ? 10 : 1;
    let x = 0;
    let y = 0;
    if (e.code === 'ArrowLeft') x = -step;
    else if (e.code === 'ArrowRight') x = step;
    else if (e.code === 'ArrowUp') y = -step;
    else if (e.code === 'ArrowDown') y = step;
    else return false;
    if (!this.#drag) {
      const drag = beginDrag({ x: 0, y: 0 }, ctx);
      if (drag) {
        const nudge = () => commitDrag(drag, { x, y }, ctx);
        if (!drag.floating || ctx.ensureRasterized(nudge)) nudge();
      }
    }
    return true;
  }

  drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext): void {
    const drag = this.#drag;
    if (!drag?.previewOffset || drag.snapEdges.length === 0) return;
    drawSnapGuides(g, ctx, drag.snapEdges);
  }
}

function movingLayers(ctx: ToolContext): Layer[] {
  const active = ctx.doc.activeLayer;
  if (!active) return [];
  const focused = focusedGroupId(ctx.doc);
  if (ctx.doc.selection) return focused ? [] : [active];
  const group = focused ? ctx.doc.groupById(focused) : undefined;
  const ids = group ? group.memberIds : selectedLayerIds(ctx.doc);
  const layers = ids.map((id) => ctx.doc.layerById(id)).filter((layer): layer is Layer => !!layer);
  return layers.some((layer) => layer.id === active.id) ? layers : [active];
}

function beginDrag(origin: Point, ctx: ToolContext): Drag | null {
  const layers = movingLayers(ctx);
  const layer = ctx.doc.activeLayer;
  if (!layer || layers.length === 0 || layers.some(layerLocked)) return null;
  const drag: Drag = {
    layer,
    layers,
    origin,
    revision: ctx.doc.history.revision,
    groupId: focusedGroupId(ctx.doc),
    previewOffset: null,
    snapEdges: [],
    floating: null,
  };
  if (!ctx.doc.selection) return drag;
  const sprite = extractSelectionSprite(layer, ctx.doc.selection);
  return sprite ? { ...drag, floating: { selection: ctx.doc.selection, ...sprite } } : null;
}

function isCurrent(drag: Drag, ctx: ToolContext): boolean {
  return (
    ctx.doc.activeLayer === drag.layer &&
    ctx.doc.history.revision === drag.revision &&
    focusedGroupId(ctx.doc) === drag.groupId &&
    drag.layers.every((layer) => !layerLocked(layer) && ctx.doc.layerById(layer.id) === layer)
  );
}

function dragOffset({ origin }: Drag, point: Point): Point {
  return { x: Math.round(point.x - origin.x), y: Math.round(point.y - origin.y) };
}

function groupRect(layers: readonly Layer[]): Rect {
  return layers.reduce((rect, layer) => unionRect(rect, layerRect(layer)), layerRect(layers[0]!));
}

function snappedOffset(drag: Drag, point: Point, ctx: ToolContext): SnapResult {
  const offset = dragOffset(drag, point);
  if (!ctx.options.move.snap || (offset.x === 0 && offset.y === 0)) return { offset, edges: [] };
  if (drag.contentRect === undefined) {
    const { floating } = drag;
    drag.contentRect = floating
      ? spriteContentBounds(floating.rect, floating.pixels)
      : layersContentBounds(
          drag.layers.filter((layer) => isEffectivelyVisible(layer, ctx.doc.groups)),
          ctx.doc.history.contentRevision,
        );
  }
  return snapOffsetToCanvas(
    drag.contentRect,
    offset,
    { width: ctx.doc.width, height: ctx.doc.height },
    snapThreshold(ctx.viewport.zoom),
  );
}

function translateRect(rect: Rect, offset: Point): Rect {
  return { ...rect, x: rect.x + offset.x, y: rect.y + offset.y };
}

function previewDrag(drag: Drag, offset: Point, ctx: ToolContext): void {
  const { layer, layers, floating } = drag;
  if (offset.x === 0 && offset.y === 0) {
    ctx.setLivePaint(null);
  } else if (floating) {
    const to = translateRect(floating.rect, offset);
    ctx.setLivePaint({
      type: 'movePixels',
      layerId: layer.id,
      rect: unionRect(floating.rect, to),
      from: floating.rect,
      to,
      pixels: floating.pixels,
      selection: floating.selection,
    });
  } else {
    const extraLayerIds = layers.filter((item) => item.id !== layer.id).map((item) => item.id);
    const rect = groupRect(layers);
    ctx.setLivePaint({
      type: 'moveLayer',
      layerId: layer.id,
      extraLayerIds: extraLayerIds.length ? extraLayerIds : undefined,
      rect: unionRect(rect, translateRect(rect, offset)),
      offset,
    });
  }
  ctx.requestRender();
}

function commitDrag({ layer, layers, floating }: Drag, offset: Point, ctx: ToolContext): void {
  if (offset.x === 0 && offset.y === 0) return;
  if (floating) {
    commitPixels(layer, floating, offset, ctx);
    return;
  }
  const label = ctx.historyLabel('moveLayer');
  const parts = layers.map((item) => {
    const before = snapshotLayerProps(item);
    return new SetLayerPropsCommand({
      layerId: item.id,
      before,
      after: { ...before, x: before.x + offset.x, y: before.y + offset.y },
      label,
    });
  });
  ctx.execute(parts.length === 1 ? parts[0]! : new CompositeCommand(label, parts));
}

function commitPixels(
  layer: Layer,
  { selection, rect, pixels }: NonNullable<Drag['floating']>,
  offset: Point,
  ctx: ToolContext,
): void {
  const dest = translateRect(rect, offset);
  const union = moveUnionRect(layer, rect, dest);
  if (!union) return;
  const before = readPixels(layer.surface, translateRect(union, { x: -layer.x, y: -layer.y }));
  const after = cloneBlock(before);
  fadeBySelection(after, union, selection);
  stampSprite(after, union, pixels, dest);
  const label = ctx.historyLabel('movePixels');
  ctx.execute(
    new CompositeCommand(label, [
      new PixelPatchCommand({ layerId: layer.id, rect: union, before, after, label }),
      new SetSelectionCommand({
        before: selection,
        after: selection.translate(offset.x, offset.y),
        label,
      }),
    ]),
  );
}
