import { markRaw } from 'vue';
import { Document } from '../document/Document';
import { AddLayerCommand } from '../document/history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../document/history/commands/RemoveLayerCommand';
import { ReorderLayerCommand } from '../document/history/commands/ReorderLayerCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../document/history/commands/SetLayerPropsCommand';
import { Layer } from '../document/Layer';
import {
  canMergeDown,
  canStampVisible,
  mergeDownCommand,
  mergeVisibleCommand,
  stampVisibleCommand,
} from '../document/ops/merge';
import { rasterizeCommand } from '../document/ops/rasterize';
import type { BlendMode } from '../document/ops/blendModes';
import type { DocumentId, LayerId } from '../lib/id';
import { runGeometryEdit } from './documentLifecycle';
import { S } from './strings';
import { useUiStore } from './stores/ui';
import type { WorkspaceHost } from './workspaceHost';

export function selectLayer(store: WorkspaceHost, layerId: LayerId): void {
  const doc = store.activeDocument();
  if (!doc || doc.activeLayerId === layerId || !doc.layerById(layerId)) return;
  store.commitLayerOpacity();
  doc.selectLayer(layerId);
}

export function toggleVisibility(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.layerById(layerId);
  if (!doc || !layer) return;
  const before = snapshotLayerProps(layer);
  const after = { ...before, visible: !before.visible };
  doc.execute(
    new SetLayerPropsCommand({
      layerId,
      before,
      after,
      label: S.history.layerVisibility,
    }),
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
  if (!doc || !layer || layer.blendMode === blendMode) return;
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
  if (!doc || !layer || !Number.isFinite(opacity)) return;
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

export function moveLayer(store: WorkspaceHost, from: number, to: number): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || from === to) return;
  doc.execute(new ReorderLayerCommand({ from, to, label: S.history.reorderLayer }));
}

export function bringLayerToFront(store: WorkspaceHost, layerId: LayerId): void {
  const doc = store.activeDocument();
  if (!doc) return;
  const from = doc.layerIndex(layerId);
  if (from < 0) return;
  moveLayer(store, from, doc.layers.length - 1);
}

export function sendLayerToBack(store: WorkspaceHost, layerId: LayerId): void {
  const doc = store.activeDocument();
  if (!doc) return;
  const from = doc.layerIndex(layerId);
  if (from < 0) return;
  moveLayer(store, from, 0);
}

export function createLayer(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc) return;
  const at = doc.layerIndex(doc.activeLayerId);
  const layer = new Layer({
    name: S.layers.layerName(doc.nextLayerNumber),
    width: doc.width,
    height: doc.height,
  });
  doc.execute(
    new AddLayerCommand({
      layer,
      index: at + 1,
      prevActiveId: doc.activeLayerId,
      numberDelta: 1,
      label: S.history.newLayer,
    }),
  );
}

export function duplicateLayer(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const src = doc?.layerById(layerId);
  if (!doc || !src) return;
  const at = doc.layerIndex(layerId);
  const copy = src.clone(src.name + S.layers.copySuffix);
  doc.execute(
    new AddLayerCommand({
      layer: copy,
      index: at + 1,
      prevActiveId: doc.activeLayerId,
      numberDelta: 0,
      label: S.history.duplicateLayer,
    }),
  );
}

export function deleteLayer(store: WorkspaceHost, layerId: LayerId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || doc.layers.length <= 1) return;
  const at = doc.layerIndex(layerId);
  if (at < 0) return;
  const fallback = doc.layers[at === 0 ? 1 : at - 1];
  if (!fallback) return;
  doc.execute(
    new RemoveLayerCommand({
      layerId,
      nextActiveId: fallback.id,
      label: S.history.deleteLayer,
    }),
  );
}

export function rasterizeActiveLayer(store: WorkspaceHost): void {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer) return;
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
  if (!doc || doc.layers.length < 2 || !doc.layers.some((l) => l.visible)) return;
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
