/**
 * Workspace：持有 markRaw 的 Document，向 UI 发布响应式摘要。
 */
import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import { createDocument } from '../../document/createDocument';
import type { Document } from '../../document/Document';
import { AddLayerCommand } from '../../document/history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../../document/history/commands/RemoveLayerCommand';
import { ReorderLayerCommand } from '../../document/history/commands/ReorderLayerCommand';
import {
  layerPropsEqual,
  SetLayerPropsCommand,
  snapshotLayerProps,
  type LayerProps,
} from '../../document/history/commands/SetLayerPropsCommand';
import { Layer } from '../../document/Layer';
import { hexToRgba, RGBA_WHITE } from '../../lib/color';
import type { DocumentId, LayerId } from '../../lib/id';
import { S } from '../strings';
import { useUiStore } from './ui';

export interface LayerSummary {
  id: LayerId;
  name: string;
  visible: boolean;
  /** 0..100，供图层面板显示 */
  opacity: number;
  isText: boolean;
  filled: boolean;
  thumbVersion: number;
}

export interface DocumentSummary {
  id: DocumentId;
  name: string;
  title: string;
  width: number;
  height: number;
  /** 百分比，如 100 */
  zoom: number;
  dirty: boolean;
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
  layers: LayerSummary[];
  activeLayerId: LayerId;
}

export type NewDocumentBackground = 'white' | 'transparent' | 'foreground';

type OpacityGesture = { layerId: LayerId; before: LayerProps };

function opacity100(opacity: number): number {
  return Math.max(0, Math.min(100, Math.round(opacity * 100)));
}

function summaryOf(doc: Document): DocumentSummary {
  const active = doc.activeLayer;
  const zoom = Math.round(doc.view.zoom * 100);
  const title = S.tabs.title(doc.name, zoom, active?.name ?? '');
  return {
    id: doc.id,
    name: doc.name,
    title: doc.dirty ? title + S.tabs.dirtyMark : title,
    width: doc.width,
    height: doc.height,
    zoom,
    dirty: doc.dirty,
    hasSelection: doc.selection !== null,
    canUndo: doc.history.canUndo,
    canRedo: doc.history.canRedo,
    undoLabel: doc.history.undoLabel,
    redoLabel: doc.history.redoLabel,
    layers: doc.layers.map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      opacity: opacity100(l.opacity),
      isText: l.isText,
      filled: l.filled,
      thumbVersion: 0,
    })),
    activeLayerId: doc.activeLayerId,
  };
}

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({
    summaries: [] as DocumentSummary[],
    activeDocumentId: '' as DocumentId | '',
    nextUntitled: 1,
    documents: markRaw(new Map<DocumentId, Document>()),
    unsubscribers: markRaw(new Map<DocumentId, () => void>()),
    opacityGesture: null as OpacityGesture | null,
  }),

  getters: {
    activeSummary(state): DocumentSummary | undefined {
      return state.summaries.find((t) => t.id === state.activeDocumentId);
    },
    activeLayer(): LayerSummary | undefined {
      const tab = this.activeSummary;
      return tab?.layers.find((l) => l.id === tab.activeLayerId);
    },
    activeLayerIndex(): number {
      const tab = this.activeSummary;
      return tab ? tab.layers.findIndex((l) => l.id === tab.activeLayerId) : -1;
    },
    suggestedUntitledName(state): string {
      return S.tabs.untitled(state.nextUntitled);
    },
    hasDirtyDocuments(state): boolean {
      return state.summaries.some((t) => t.dirty);
    },
  },

  actions: {
    documentOf(id: DocumentId): Document | undefined {
      return this.documents.get(id);
    },
    activeDocument(): Document | undefined {
      return this.activeDocumentId ? this.documents.get(this.activeDocumentId) : undefined;
    },

    activateTab(id: DocumentId) {
      if (this.documents.has(id)) this.activeDocumentId = id;
    },

    requestCloseTab(id: DocumentId) {
      const doc = this.documents.get(id);
      if (!doc) return;
      if (!doc.dirty) {
        this.closeDocument(id);
        return;
      }
      const ui = useUiStore();
      ui.askConfirm({
        title: S.tabs.discardTitle,
        message: S.tabs.discardChanges(doc.name),
        onOk: () => this.closeDocument(id),
      });
    },

    closeDocument(id: DocumentId) {
      const i = this.summaries.findIndex((t) => t.id === id);
      if (i < 0) return;
      this.unsubscribers.get(id)?.();
      this.unsubscribers.delete(id);
      this.documents.delete(id);
      this.summaries.splice(i, 1);
      if (this.activeDocumentId === id) {
        const next = this.summaries[Math.min(i, this.summaries.length - 1)];
        this.activeDocumentId = next?.id ?? '';
      }
    },

    createNewDocument(opts: {
      name: string;
      width: number;
      height: number;
      background: NewDocumentBackground;
      foregroundHex: string;
    }) {
      const trimmed = opts.name.trim() || this.suggestedUntitledName;
      const transparent = opts.background === 'transparent';
      const fill =
        opts.background === 'white'
          ? RGBA_WHITE
          : opts.background === 'foreground'
            ? hexToRgba(opts.foregroundHex)
            : undefined;
      const doc = markRaw(
        createDocument({
          name: trimmed,
          width: opts.width,
          height: opts.height,
          baseLayerName: transparent ? S.layers.layerName(1) : S.layers.background,
          nextLayerNumber: transparent ? 2 : 1,
          fill,
        }),
      );
      this.attachDocument(doc);
      if (trimmed === S.tabs.untitled(this.nextUntitled) || opts.name.trim() === '') {
        this.nextUntitled += 1;
      }
    },

    attachDocument(doc: Document) {
      this.documents.set(doc.id, doc);
      const refresh = () => this.replaceSummary(doc.id);
      const off1 = doc.events.on('structure', refresh);
      const off2 = doc.events.on('history', refresh);
      this.unsubscribers.set(doc.id, () => {
        off1();
        off2();
      });
      this.summaries.push(summaryOf(doc));
      this.activeDocumentId = doc.id;
    },

    replaceSummary(id: DocumentId) {
      const doc = this.documents.get(id);
      const i = this.summaries.findIndex((t) => t.id === id);
      if (!doc || i < 0) return;
      this.summaries.splice(i, 1, summaryOf(doc));
    },

    selectLayer(layerId: LayerId) {
      this.activeDocument()?.selectLayer(layerId);
    },

    toggleVisibility(layerId: LayerId) {
      const doc = this.activeDocument();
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
    },

    renameLayer(layerId: LayerId, name: string) {
      const trimmed = name.trim();
      const doc = this.activeDocument();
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
    },

    beginLayerOpacity(layerId: LayerId) {
      const layer = this.activeDocument()?.layerById(layerId);
      if (!layer) return;
      this.opacityGesture = { layerId, before: snapshotLayerProps(layer) };
    },

    previewLayerOpacity(layerId: LayerId, opacity: number) {
      const doc = this.activeDocument();
      const layer = doc?.layerById(layerId);
      if (!doc || !layer) return;
      if (!this.opacityGesture || this.opacityGesture.layerId !== layerId) {
        this.opacityGesture = { layerId, before: snapshotLayerProps(layer) };
      }
      layer.opacity = Math.max(0, Math.min(1, opacity / 100));
      doc.notifyStructure();
    },

    commitLayerOpacity(layerId: LayerId) {
      const doc = this.activeDocument();
      const layer = doc?.layerById(layerId);
      const before =
        this.opacityGesture?.layerId === layerId ? this.opacityGesture.before : undefined;
      this.opacityGesture = null;
      if (!doc || !layer || !before) return;
      const after = snapshotLayerProps(layer);
      if (layerPropsEqual(before, after)) return;
      doc.commit(
        new SetLayerPropsCommand({
          layerId,
          before,
          after,
          label: S.history.layerOpacity,
        }),
      );
    },

    moveLayer(from: number, to: number) {
      const doc = this.activeDocument();
      if (!doc || from === to) return;
      doc.execute(new ReorderLayerCommand({ from, to, label: S.history.reorderLayer }));
    },

    createLayer() {
      const doc = this.activeDocument();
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
    },

    duplicateLayer(layerId: LayerId) {
      const doc = this.activeDocument();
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
    },

    deleteLayer(layerId: LayerId) {
      const doc = this.activeDocument();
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
    },

    undo() {
      this.activeDocument()?.undo();
    },
    redo() {
      this.activeDocument()?.redo();
    },
  },
});
