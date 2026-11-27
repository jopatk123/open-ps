import type { Document } from '../document/Document';
import { layerRect, Layer } from '../document/Layer';
import { LayerGroup } from '../document/LayerGroup';
import { setLayerSelection } from '../document/layerSelection';
import { extractLayerSprite } from '../document/ops/floatPixels';
import { insertLayersCommand, planLayerInsertion } from '../document/ops/insertLayer';
import { writePixels } from '../document/surface';
import { unionRect, type Point, type Rect } from '../lib/geometry';
import { layersContentBounds } from '../tools/move/contentBounds';
import type { MoveDrag } from '../tools/move/MoveTool';
import type { DocumentView } from './documentView';
import { S } from './strings';

export interface CrossDocumentDrag {
  source: Document;
  revision: number;
  origin: Point;
  layers: Layer[];
  group?: LayerGroup;
  bounds: Rect;
}

export interface LayerDrop {
  offset: Point;
  rect: Rect;
}

export interface LayerDropPreview {
  drag: CrossDocumentDrag;
  drop: LayerDrop;
}

export function copyMoveDrag(source: Document, drag: MoveDrag): CrossDocumentDrag | null {
  const originals = new Set(drag.layers);
  const layers = source.layers.filter((layer) => originals.has(layer));
  const sourceGroup = drag.groupId ? source.groupById(drag.groupId) : undefined;
  const copies = drag.floating
    ? copySelection(drag.layer, drag.floating.selection)
    : layers.map((layer) => layer.clone(layer.name));
  if (!copies.length) return null;
  const group =
    sourceGroup &&
    new LayerGroup({
      name: sourceGroup.name,
      visible: sourceGroup.visible,
      memberIds: copies.map((layer) => layer.id),
    });
  const content =
    group?.visible === false
      ? null
      : layersContentBounds(
          (drag.floating ? copies : layers).filter((layer) => layer.visible && layer.opacity > 0),
          source.history.contentRevision,
        );
  const bounds =
    content ??
    copies.reduce<Rect>((rect, layer) => unionRect(rect, layerRect(layer)), layerRect(copies[0]!));
  return {
    source,
    revision: source.history.revision,
    origin: drag.origin,
    layers: copies,
    group,
    bounds,
  };
}

function copySelection(layer: Layer, selection: NonNullable<Document['selection']>): Layer[] {
  const sprite = extractLayerSprite(layer, selection);
  if (!sprite) return [];
  const copy = new Layer({
    name: layer.name,
    ...sprite.rect,
    opacity: layer.opacity,
    blendMode: layer.blendMode,
    visible: layer.visible,
  });
  writePixels(copy.surface, sprite.pixels, 0, 0);
  return [copy];
}

export function locateLayerDrop(
  drag: CrossDocumentDrag,
  view: DocumentView,
  screen: Point,
  shift: boolean,
): LayerDrop | null {
  const { doc, viewport } = view;
  const point = viewport.toDoc(screen);
  if (
    doc === drag.source ||
    point.x < 0 ||
    point.y < 0 ||
    point.x >= doc.width ||
    point.y >= doc.height
  ) {
    return null;
  }
  const sameSize = doc.width === drag.source.width && doc.height === drag.source.height;
  if (shift && !sameSize) return centerLayerDrop(drag, viewport.toDoc(viewport.center()));
  return offsetLayerDrop(
    drag,
    shift
      ? { x: 0, y: 0 }
      : { x: Math.round(point.x - drag.origin.x), y: Math.round(point.y - drag.origin.y) },
  );
}

/** 标签没有抓取点：同尺寸沿用源坐标，异尺寸居中在目标可见画布。 */
export function locateTabDrop(drag: CrossDocumentDrag, view: DocumentView): LayerDrop {
  const { doc, viewport } = view;
  if (doc.width === drag.source.width && doc.height === drag.source.height) {
    return offsetLayerDrop(drag, { x: 0, y: 0 });
  }
  const visible = viewport.visibleDocRect() ?? { x: 0, y: 0, width: doc.width, height: doc.height };
  return centerLayerDrop(drag, {
    x: visible.x + visible.width / 2,
    y: visible.y + visible.height / 2,
  });
}

function centerLayerDrop(drag: CrossDocumentDrag, center: Point): LayerDrop {
  const { bounds } = drag;
  return offsetLayerDrop(drag, {
    x: Math.round(center.x - bounds.x - bounds.width / 2),
    y: Math.round(center.y - bounds.y - bounds.height / 2),
  });
}

function offsetLayerDrop({ bounds }: CrossDocumentDrag, offset: Point): LayerDrop {
  return { offset, rect: { ...bounds, x: bounds.x + offset.x, y: bounds.y + offset.y } };
}

export function previewLayerDrop(drag: CrossDocumentDrag, view: DocumentView, drop: LayerDrop) {
  const { doc, viewport } = view;
  const { index, groups } = planLayerInsertion(doc, drag.layers, { group: drag.group });
  const layers = [...doc.layers];
  layers.splice(index, 0, ...drag.layers);
  return view.compositor.compositeLive(
    {
      type: 'moveLayer',
      layerId: drag.layers[0]!.id,
      extraLayerIds: drag.layers.slice(1).map((layer) => layer.id),
      rect: drop.rect,
      offset: drop.offset,
    },
    { layers, groups, clip: viewport.visibleDocRect() },
  );
}

export function commitLayerDrop(drag: CrossDocumentDrag, doc: Document, drop: LayerDrop): void {
  for (const layer of drag.layers) {
    layer.x += drop.offset.x;
    layer.y += drop.offset.y;
  }
  const plan = planLayerInsertion(doc, drag.layers, { group: drag.group });
  doc.execute(insertLayersCommand(doc, drag.layers, plan, S.history.duplicateTo));
  setLayerSelection(
    doc,
    drag.layers.map((layer) => layer.id),
    doc.activeLayerId,
  );
}
