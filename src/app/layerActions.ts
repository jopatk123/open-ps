import { SetGroupsCommand } from '../document/history/commands/SetGroupsCommand';
import { snapshotGroups } from '../document/LayerGroup';
import { markRaw } from 'vue';
import { Document } from '../document/Document';
import { CompositeCommand } from '../document/history/Command';
import { AddLayerCommand } from '../document/history/commands/AddLayerCommand';
import { deleteLayersCommand } from '../document/ops/deleteLayers';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../document/history/commands/SetLayerPropsCommand';
import { collapsedGroupIds, focusedGroupId, setGroupFocus } from '../document/groupSession';
import { setMaskEditLayer } from '../document/maskSession';
import {
  actingLayerIds,
  layerSelectAnchor,
  selectedLayerIds,
  setLayerSelection,
} from '../document/layerSelection';
import { Layer } from '../document/Layer';

import {
  groupOfLayer,
  isEffectivelyVisible,
  moveSelectionToEdge,
  panelRows,
  rangeVisibleLayerIds,
  reorderByPanelDrop,
} from '../document/ops/layerGroups';
import { insertLayerAboveCommand } from '../document/ops/insertLayer';
import { nearestLayerId } from '../document/ops/layerOrder';
import { reorderDocumentLayers } from './groupActions';
import { canEditLayerPixels, layerLocked } from '../document/ops/layerLock';
import {
  canMergeDown,
  canMergeVisible,
  canStampVisible,
  mergeDownCommand,
  mergeVisibleCommand,
  stampVisibleCommand,
} from '../document/ops/merge';
import { rasterizeCommand } from '../document/ops/rasterize';
import type { BlendMode } from '../document/ops/blendModes';
import { clamp } from '../lib/geometry';
import type { DocumentId, LayerId } from '../lib/id';
import { runGeometryEdit } from './documentLifecycle';
import { S } from './strings';
import { useUiStore } from './stores/ui';
import type { WorkspaceHost } from './workspaceHost';

export type LayerSelectMode = 'exclusive' | 'toggle' | 'range';

export const LAYER_ORIGIN_MIN = -100000;
export const LAYER_ORIGIN_MAX = 100000;

export function selectLayer(
  store: WorkspaceHost,
  layerId: LayerId,
  mode: LayerSelectMode = 'exclusive',
): void {
  const doc = store.activeDocument();
  if (!doc || !doc.layerById(layerId)) return;
  store.commitLayerOpacity();
  setGroupFocus(doc, null);
  setMaskEditLayer(doc, null);
  const stack = doc.layers.map((layer) => layer.id);
  if (mode === 'toggle') {
    const selected = [...selectedLayerIds(doc)];
    const at = selected.indexOf(layerId);
    if (at >= 0) {
      if (selected.length === 1) {
        setLayerSelection(doc, selected, layerId);
        doc.selectLayer(layerId);
        store.replaceSummary(doc.id);
        return;
      }
      selected.splice(at, 1);
      if (doc.activeLayerId === layerId) {
        const next = nearestLayerId(stack, selected, layerId);
        if (next) doc.selectLayer(next);
      }
      setLayerSelection(doc, selected, layerId);
      store.replaceSummary(doc.id);
      return;
    }
    setLayerSelection(doc, [...selected, layerId], layerId);
    doc.selectLayer(layerId);
    store.replaceSummary(doc.id);
    return;
  }
  if (mode === 'range') {
    const rows = panelRows(stack, doc.groups, collapsedGroupIds(doc));
    const anchor = layerSelectAnchor(doc);
    setLayerSelection(doc, rangeVisibleLayerIds(rows, stack, anchor, layerId), anchor);
    doc.selectLayer(layerId);
    store.replaceSummary(doc.id);
    return;
  }
  setLayerSelection(doc, [layerId], layerId);
  doc.selectLayer(layerId);
  store.replaceSummary(doc.id);
}

export function toggleLayerLock(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.layerById(layerId);
  if (!doc || !layer) return;
  const locked = !layer.locked;
  const ids = actingLayerIds(doc, layerId);
  const parts = ids.flatMap((id) => {
    const item = doc.layerById(id);
    if (!item || item.locked === locked) return [];
    const before = snapshotLayerProps(item);
    return [
      new SetLayerPropsCommand({
        layerId: id,
        before,
        after: { ...before, locked },
        label: locked ? S.history.lockLayer : S.history.unlockLayer,
      }),
    ];
  });
  if (parts.length === 0) return;
  const label = locked ? S.history.lockLayer : S.history.unlockLayer;
  doc.execute(parts.length === 1 ? parts[0]! : new CompositeCommand(label, parts));
}

export function toggleVisibility(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.layerById(layerId);
  if (!doc || !layer) return;
  const visible = !layer.visible;
  const ids = actingLayerIds(doc, layerId);
  const parts = ids.flatMap((id) => {
    const item = doc.layerById(id);
    if (!item || item.visible === visible) return [];
    const before = snapshotLayerProps(item);
    return [
      new SetLayerPropsCommand({
        layerId: id,
        before,
        after: { ...before, visible },
        label: S.history.layerVisibility,
      }),
    ];
  });
  if (parts.length === 0) return;
  doc.execute(
    parts.length === 1 ? parts[0]! : new CompositeCommand(S.history.layerVisibility, parts),
  );
}

function editableTargets(doc: Document, id: LayerId) {
  const ids = new Set(actingLayerIds(doc, id));
  const layers = doc.layers.filter((layer) => ids.has(layer.id));
  return layers.some((layer) => layerLocked(layer)) ? [] : layers;
}

export function setLayerBlendMode(
  store: WorkspaceHost,
  layerId: LayerId,
  blendMode: BlendMode,
): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc) return;
  const label = S.history.layerBlendMode;
  const parts = editableTargets(doc, layerId)
    .filter((layer) => layer.blendMode !== blendMode)
    .map((layer) => {
      const before = snapshotLayerProps(layer);
      return new SetLayerPropsCommand({
        layerId: layer.id,
        before,
        after: { ...before, blendMode },
        label,
      });
    });
  if (parts.length) doc.execute(new CompositeCommand(label, parts));
}

export function renameLayer(store: WorkspaceHost, layerId: LayerId, name: string): void {
  store.commitLayerOpacity();
  const trimmed = name.trim();
  const doc = store.activeDocument();
  const layer = doc?.layerById(layerId);
  if (!doc || !layer || !trimmed || trimmed === layer.name) return;
  const before = snapshotLayerProps(layer);
  const after = { ...before, name: trimmed };
  doc.execute(
    new SetLayerPropsCommand({
      layerId,
      before,
      after,
      label: S.history.renameLayer,
    }),
  );
}

export function previewLayerOpacity(store: WorkspaceHost, layerId: LayerId, opacity: number): void {
  const doc = store.activeDocument();
  if (!doc || !Number.isFinite(opacity)) return;
  const next = clamp(opacity / 100, 0, 1);
  const layers = editableTargets(doc, layerId);
  if (layers.every((layer) => layer.opacity === next)) return;
  const gesture = store.opacityGesture;
  if (gesture?.documentId !== doc.id || gesture.layerId !== layerId) {
    store.commitLayerOpacity();
    store.opacityGesture = {
      documentId: doc.id,
      layerId,
      before: layers.map(({ id, opacity }) => ({ id, opacity })),
    };
  }
  for (const layer of layers) layer.opacity = next;
  doc.notifyStructure();
}

export function commitLayerOpacity(store: WorkspaceHost): void {
  store.commitTextStyleGesture();
  commitLayerOrigin(store);
  const gesture = store.opacityGesture;
  if (!gesture) return;
  store.opacityGesture = null;
  const doc = store.documents.get(gesture.documentId);
  if (!doc) return;
  const label = S.history.layerOpacity;
  const parts = gesture.before.flatMap(({ id, opacity }) => {
    const layer = doc.layerById(id);
    if (!layer || layer.opacity === opacity) return [];
    const after = snapshotLayerProps(layer);
    return [new SetLayerPropsCommand({ layerId: id, before: { ...after, opacity }, after, label })];
  });
  if (parts.length) doc.commit(new CompositeCommand(label, parts));
}

function canEditLayerOrigin(doc: Document): boolean {
  return (
    !doc.selection &&
    !focusedGroupId(doc) &&
    selectedLayerIds(doc).length <= 1 &&
    canEditLayerPixels(doc.activeLayer)
  );
}

export function previewLayerOrigin(store: WorkspaceHost, axis: 'x' | 'y', value: number): void {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || !canEditLayerOrigin(doc)) return;
  if (store.activeView()?.livePaint?.type === 'moveLayer') return;
  if (!Number.isFinite(value)) return;
  const next = clamp(Math.round(value), LAYER_ORIGIN_MIN, LAYER_ORIGIN_MAX);
  if (layer[axis] === next) return;
  const gesture = store.originGesture;
  if (gesture?.documentId !== doc.id || gesture.layerId !== layer.id) {
    store.commitLayerOpacity();
    store.originGesture = {
      documentId: doc.id,
      layerId: layer.id,
      beforeX: layer.x,
      beforeY: layer.y,
    };
  }
  layer[axis] = next;
  doc.notifyStructure();
}

export function commitLayerOrigin(store: WorkspaceHost): void {
  const gesture = store.originGesture;
  if (!gesture) return;
  store.originGesture = null;
  const { documentId, layerId, beforeX, beforeY } = gesture;
  const doc = store.documents.get(documentId);
  const layer = doc?.layerById(layerId);
  if (!doc || !layer || (layer.x === beforeX && layer.y === beforeY)) return;
  const after = snapshotLayerProps(layer);
  doc.commit(
    new SetLayerPropsCommand({
      layerId,
      before: { ...after, x: beforeX, y: beforeY },
      after,
      label: S.history.moveLayer,
    }),
  );
}

export function moveLayer(store: WorkspaceHost, from: number, to: number): void {
  const doc = store.activeDocument();
  const moved = doc?.layers[from];
  const target = doc?.layers[to];
  if (!doc || from === to || !moved || !target) return;
  const group = groupOfLayer(doc.groups, moved.id);
  if (group && !group.memberIds.includes(target.id)) return;
  const order = doc.layers.map((layer) => layer.id);
  order.splice(from, 1);
  order.splice(to, 0, moved.id);
  reorderDocumentLayers(store, [moved.id], order);
}

export function dropSelectedLayers(store: WorkspaceHost, displayInsertAt: number): void {
  const doc = store.activeDocument();
  if (!doc) return;
  const stack = doc.layers.map((layer) => layer.id);
  const focused = focusedGroupId(doc);
  const order = reorderByPanelDrop({
    stackIds: stack,
    groups: doc.groups,
    collapsed: collapsedGroupIds(doc),
    moving: focused
      ? { type: 'group', id: focused }
      : { type: 'layers', ids: selectedLayerIds(doc) },
    displayInsertAt,
  });
  if (!order) return;
  const acting = focused ? (doc.groupById(focused)?.memberIds ?? []) : selectedLayerIds(doc);
  reorderDocumentLayers(store, acting, order);
}

export function bringLayerToFront(store: WorkspaceHost, layerId: LayerId): void {
  moveActingToEdge(store, layerId, 'front');
}

export function sendLayerToBack(store: WorkspaceHost, layerId: LayerId): void {
  moveActingToEdge(store, layerId, 'back');
}

function moveActingToEdge(store: WorkspaceHost, layerId: LayerId, edge: 'front' | 'back'): void {
  const doc = store.activeDocument();
  if (!doc) return;
  const stack = doc.layers.map((layer) => layer.id);
  const focused = focusedGroupId(doc);
  const moving = focused
    ? ({ type: 'group', id: focused } as const)
    : ({ type: 'layers', ids: actingLayerIds(doc, layerId) } as const);
  const order = moveSelectionToEdge(stack, doc.groups, moving, edge);
  if (!order) return;
  const acting = moving.type === 'group' ? (doc.groupById(moving.id)?.memberIds ?? []) : moving.ids;
  reorderDocumentLayers(store, acting, order);
}

export function createLayer(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc) return;
  const layer = new Layer({
    name: S.layers.layerName(doc.nextLayerNumber),
    width: doc.width,
    height: doc.height,
  });
  doc.execute(insertLayerAboveCommand(doc, { layer, numberDelta: 1, label: S.history.newLayer }));
}

export function duplicateLayer(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || !doc.layerById(layerId)) return;
  const ids = new Set(actingLayerIds(doc, layerId));
  const label = S.history.duplicateLayer;
  const groups = snapshotGroups(doc.groups);
  const copies: LayerId[] = [];
  const parts = [];
  let grouped = false;
  // 从底向上逐个插入，非连续选择和跨组选择也各自紧贴原层。
  for (const [index, source] of doc.layers.entries()) {
    if (!ids.has(source.id)) continue;
    const layer = source.clone(source.name + S.layers.copySuffix);
    parts.push(
      new AddLayerCommand({
        layer,
        index: index + 1 + copies.length,
        prevActiveId: copies.at(-1) ?? doc.activeLayerId,
        numberDelta: 0,
        label,
      }),
    );
    copies.push(layer.id);
    const group = groups.find((g) => g.memberIds.includes(source.id));
    if (group) {
      group.memberIds.splice(group.memberIds.indexOf(source.id) + 1, 0, layer.id);
      grouped = true;
    }
  }
  if (grouped) parts.push(new SetGroupsCommand({ before: doc.groups, after: groups, label }));
  doc.execute(new CompositeCommand(label, parts));
  setGroupFocus(doc, null);
  setLayerSelection(doc, copies, doc.activeLayerId);
  store.replaceSummary(doc.id);
}

export function deleteLayer(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || doc.layers.length <= 1) return;
  const focused = focusedGroupId(doc);
  const groupMembers = focused ? doc.groupById(focused)?.memberIds : undefined;
  const acting = (groupMembers ?? actingLayerIds(doc, layerId)).filter((id) => doc.layerById(id));
  const cmd = deleteLayersCommand(doc, acting, S.history.deleteLayer);
  if (cmd) doc.execute(cmd);
}

export function rasterizeActiveLayer(store: WorkspaceHost): void {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || layerLocked(layer)) return;
  const cmd = rasterizeCommand(layer, S.history.rasterize);
  if (cmd) doc.execute(cmd);
}

export function confirmRasterization(
  store: WorkspaceHost,
  then: () => void,
  rasterize: boolean,
): boolean {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (layer?.adjustment) return false;
  if (!doc || !layer?.isText) return true;
  if (layerLocked(layer)) return false;
  const revision = doc.history.revision;
  useUiStore().askConfirm({
    title: S.dialogs.rasterize.title,
    message: S.dialogs.rasterize.message,
    onOk: () => {
      if (
        store.activeDocument() !== doc ||
        doc.activeLayer !== layer ||
        doc.history.revision !== revision
      ) {
        return;
      }
      if (rasterize) store.rasterizeActiveLayer();
      then();
    },
  });
  return false;
}

export function mergeDown(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  store.cancelCanvasPointer();
  const doc = store.activeDocument();
  if (!doc || !canMergeDown(doc)) return;
  const topId = doc.activeLayerId;
  const revision = doc.history.revision;
  runGeometryEdit(doc, () => {
    const command = mergeDownCommand(doc, S.history.mergeDown);
    if (command) return command;
    useUiStore().askConfirm({
      title: S.dialogs.mergeDownUnsafe.title,
      message: S.dialogs.mergeDownUnsafe.message,
      okText: S.commands['layer.stampVisible'],
      onOk: () => {
        if (
          store.activeDocument() !== doc ||
          doc.activeLayerId !== topId ||
          doc.history.revision !== revision
        ) {
          return;
        }
        stampVisible(store);
      },
    });
    return null;
  });
}

export function stampVisible(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  store.cancelCanvasPointer();
  const doc = store.activeDocument();
  if (!doc || !canStampVisible(doc)) return;
  const cmd = stampVisibleCommand(
    doc,
    S.history.stampVisible,
    S.layers.layerName(doc.nextLayerNumber),
  );
  if (cmd) doc.execute(cmd);
}

export function mergeVisible(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || !canMergeVisible(doc)) return;
  const hidden = doc.layers.some((layer) => !isEffectivelyVisible(layer, doc.groups));
  const revision = doc.history.revision;
  const run = () => {
    if (store.activeDocument() !== doc || doc.history.revision !== revision) return;
    store.cancelCanvasPointer();
    runGeometryEdit(doc, () => mergeVisibleCommand(doc, S.history.mergeVisible));
  };
  if (!hidden) {
    run();
    return;
  }
  useUiStore().askConfirm({
    title: S.dialogs.mergeVisible.title,
    message: S.dialogs.mergeVisible.discardHidden,
    onOk: run,
  });
}

export function duplicateLayerTo(
  store: WorkspaceHost,
  opts: { name: string; targetId: DocumentId | 'new' },
): void {
  store.commitLayerOpacity();
  const srcDoc = store.activeDocument();
  const src = srcDoc?.activeLayer;
  if (!srcDoc || !src) return;
  const name = opts.name.trim() || src.name + S.layers.copySuffix;
  const copy = src.clone(name);
  if (opts.targetId === 'new') {
    const doc = markRaw(
      new Document({
        name: store.suggestedUntitledName,
        width: srcDoc.width,
        height: srcDoc.height,
        resolution: srcDoc.resolution,
        layers: [copy],
        activeLayerId: copy.id,
        nextLayerNumber: Math.max(srcDoc.nextLayerNumber, 2),
      }),
    );
    store.attachDocument(doc);
    store.nextUntitled += 1;
    return;
  }
  const target = store.documents.get(opts.targetId);
  if (!target) return;
  target.execute(
    new AddLayerCommand({
      layer: copy,
      index: target.layers.length,
      prevActiveId: target.activeLayerId,
      numberDelta: 0,
      label: S.history.duplicateTo,
    }),
  );
}
