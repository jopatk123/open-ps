import { markRaw } from 'vue';
import { Document } from '../document/Document';
import { CompositeCommand, type Command } from '../document/history/Command';
import { AddLayerCommand } from '../document/history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../document/history/commands/RemoveLayerCommand';
import { ReorderLayerCommand } from '../document/history/commands/ReorderLayerCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../document/history/commands/SetLayerPropsCommand';
import { collapsedGroupIds, focusedGroupId, setGroupFocus } from '../document/groupSession';
import {
  actingLayerIds,
  layerSelectAnchor,
  selectedLayerIds,
  setLayerSelection,
} from '../document/layerSelection';
import { Layer } from '../document/Layer';
import { SetGroupsCommand } from '../document/history/commands/SetGroupsCommand';
import {
  groupOfLayer,
  moveSelectionToEdge,
  panelRows,
  pruneGroups,
  rangeVisibleLayerIds,
  reorderByPanelDrop,
  withMembersAdded,
} from '../document/ops/layerGroups';
import { nearestLayerId } from '../document/ops/layerOrder';
import { reorderDocumentLayers } from './groupActions';
import { canDeleteLayerIds, canEditLayerPixels, layerLocked } from '../document/ops/layerLock';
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
  const rows = panelRows(
    doc.layers.map((layer) => layer.id),
    doc.groups,
    collapsedGroupIds(doc),
  );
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

export function setLayerBlendMode(
  store: WorkspaceHost,
  layerId: LayerId,
  blendMode: BlendMode,
): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.layerById(layerId);
  if (!doc || !layer || layerLocked(layer) || layer.blendMode === blendMode) return;
  const before = snapshotLayerProps(layer);
  const after = { ...before, blendMode };
  doc.execute(
    new SetLayerPropsCommand({
      layerId,
      before,
      after,
      label: S.history.layerBlendMode,
    }),
  );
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
  const layer = doc?.layerById(layerId);
  if (!doc || !layer || layerLocked(layer) || !Number.isFinite(opacity)) return;
  const next = Math.max(0, Math.min(1, opacity / 100));
  if (next === layer.opacity) return;
  const gesture = store.opacityGesture;
  if (gesture?.documentId !== doc.id || gesture.layerId !== layerId) {
    store.commitLayerOpacity();
    store.opacityGesture = { documentId: doc.id, layerId, before: layer.opacity };
  }
  layer.opacity = next;
  doc.notifyStructure();
}

export function commitLayerOpacity(store: WorkspaceHost): void {
  store.commitTextStyleGesture();
  commitLayerOrigin(store);
  const gesture = store.opacityGesture;
  if (!gesture) return;
  store.opacityGesture = null;
  const { documentId, layerId, before } = gesture;
  const doc = store.documents.get(documentId);
  const layer = doc?.layerById(layerId);
  if (!doc || !layer || layer.opacity === before) return;
  const after = snapshotLayerProps(layer);
  doc.commit(
    new SetLayerPropsCommand({
      layerId,
      before: { ...after, opacity: before },
      after,
      label: S.history.layerOpacity,
    }),
  );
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
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const moved = doc?.layers[from];
  if (!doc || from === to || !moved || layerLocked(moved)) return;
  doc.execute(new ReorderLayerCommand({ from, to, label: S.history.reorderLayer }));
}

export function dropSelectedLayers(store: WorkspaceHost, displayInsertAt: number): void {
  const doc = store.activeDocument();
  if (!doc) return;
  const stack = doc.layers.map((layer) => layer.id);
  const focused = focusedGroupId(doc);
  const order = focused
    ? reorderByPanelDrop({
        stackIds: stack,
        groups: doc.groups,
        collapsed: collapsedGroupIds(doc),
        moving: { type: 'group', id: focused },
        displayInsertAt,
      })
    : reorderByPanelDrop({
        stackIds: stack,
        groups: doc.groups,
        collapsed: collapsedGroupIds(doc),
        moving: { type: 'layers', ids: selectedLayerIds(doc) },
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
  const focused = focusedGroupId(doc);
  const focusedGroup = focused ? doc.groupById(focused) : undefined;
  const at = focusedGroup
    ? Math.max(...focusedGroup.memberIds.map((id) => doc.layerIndex(id)))
    : doc.layerIndex(doc.activeLayerId);
  const layer = new Layer({
    name: S.layers.layerName(doc.nextLayerNumber),
    width: doc.width,
    height: doc.height,
  });
  const add = new AddLayerCommand({
    layer,
    index: at + 1,
    prevActiveId: doc.activeLayerId,
    numberDelta: 1,
    label: S.history.newLayer,
  });
  const container = focusedGroup ? undefined : groupOfLayer(doc.groups, doc.activeLayerId);
  if (!container) {
    doc.execute(add);
    if (focused) setGroupFocus(doc, null);
    return;
  }
  const afterStack = [...doc.layers.map((item) => item.id)];
  afterStack.splice(at + 1, 0, layer.id);
  doc.execute(
    new CompositeCommand(S.history.newLayer, [
      add,
      new SetGroupsCommand({
        before: doc.groups,
        after: withMembersAdded(doc.groups, container.id, layer.id, doc.activeLayerId, afterStack),
        label: S.history.newLayer,
      }),
    ]),
  );
}

export function duplicateLayer(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const src = doc?.layerById(layerId);
  if (!doc || !src) return;
  const at = doc.layerIndex(layerId);
  const copy = src.clone(src.name + S.layers.copySuffix);
  const add = new AddLayerCommand({
    layer: copy,
    index: at + 1,
    prevActiveId: doc.activeLayerId,
    numberDelta: 0,
    label: S.history.duplicateLayer,
  });
  const container = groupOfLayer(doc.groups, layerId);
  if (!container) {
    doc.execute(add);
    return;
  }
  const afterStack = [...doc.layers.map((item) => item.id)];
  afterStack.splice(at + 1, 0, copy.id);
  doc.execute(
    new CompositeCommand(S.history.duplicateLayer, [
      add,
      new SetGroupsCommand({
        before: doc.groups,
        after: withMembersAdded(doc.groups, container.id, copy.id, layerId, afterStack),
        label: S.history.duplicateLayer,
      }),
    ]),
  );
}

export function deleteLayer(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || doc.layers.length <= 1) return;
  const focused = focusedGroupId(doc);
  const groupMembers = focused ? doc.groupById(focused)?.memberIds : undefined;
  const acting = (groupMembers ?? actingLayerIds(doc, layerId)).filter((id) => doc.layerById(id));
  if (!canDeleteLayerIds(doc.layers, acting)) return;
  const deleteSet = new Set(acting);
  if (deleteSet.size >= doc.layers.length) deleteSet.delete(doc.layers[0]!.id);
  if (deleteSet.size === 0) return;
  let nextActive = doc.activeLayerId;
  if (deleteSet.has(nextActive)) {
    const minIdx = Math.min(
      ...[...deleteSet].map((id) => doc.layerIndex(id)).filter((index) => index >= 0),
    );
    nextActive =
      [...doc.layers.slice(0, minIdx)].reverse().find((layer) => !deleteSet.has(layer.id))?.id ??
      doc.layers.find((layer) => !deleteSet.has(layer.id))?.id ??
      nextActive;
  }
  const parts: Command[] = [...deleteSet]
    .sort((a, b) => doc.layerIndex(b) - doc.layerIndex(a))
    .map(
      (id) =>
        new RemoveLayerCommand({
          layerId: id,
          nextActiveId: nextActive,
          label: S.history.deleteLayer,
        }),
    );
  if (parts.length === 0) return;
  const remaining = doc.layers.filter((layer) => !deleteSet.has(layer.id)).map((layer) => layer.id);
  const afterGroups = pruneGroups(doc.groups, remaining);
  if (doc.groups.length > 0) {
    parts.unshift(
      new SetGroupsCommand({
        before: doc.groups,
        after: afterGroups,
        label: S.history.deleteLayer,
      }),
    );
  }
  doc.execute(parts.length === 1 ? parts[0]! : new CompositeCommand(S.history.deleteLayer, parts));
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
  const hidden = doc.layers.some((l) => !l.visible);
  const run = () => {
    if (store.activeDocument() !== doc) return;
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
