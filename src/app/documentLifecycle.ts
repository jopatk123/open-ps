import { markRaw } from 'vue';
import { createDocument } from '../document/createDocument';
import type { Document } from '../document/Document';
import { LayerSurfaceSizeError } from '../document/ops/canvasGeometry';
import { canvasSizeCommand, type CanvasSizeOpts } from '../document/ops/canvasSize';
import { imageSizeCommand, type ImageSizeOpts } from '../document/ops/imageSize';
import { isEmbeddedFrame, triggerDownload } from '../export/download';
import { encodeDocument } from '../export/encode';
import { exportFileName, type ExportFormat } from '../export/formats';
import type { Command } from '../document/history/Command';
import { hexToRgba, RGBA_WHITE } from '../lib/color';
import type { DocumentId, LayerId } from '../lib/id';
import { DocumentView } from './documentView';
import {
  importErrorMessage,
  openImageFile,
  openOpsFile,
  openPdfFile,
  shouldOpenAsOps,
  shouldOpenAsPdf,
} from './importDocuments';
import { onDocumentClosed, scheduleDraft } from './drafts';
import { S } from './strings';
import { useContentAwareFillStore } from './stores/contentAwareFill';
import { useUiStore } from './stores/ui';
import { discardLayerThumbs, syncLayerThumbVersions } from './layerThumbs';
import { summaryOf } from './stores/workspaceSummary';
import type { WorkspaceHost } from './workspaceHost';

export type NewDocumentBackground = 'white' | 'transparent' | 'foreground';

export interface EncodedExport {
  documentId: DocumentId;
  revision: number;
  format: ExportFormat;
  blob: Blob;
  preserveProject: boolean;
}

export function runGeometryEdit(doc: Document, createCommand: () => Command | null): boolean {
  try {
    const command = createCommand();
    if (command) doc.execute(command);
    return true;
  } catch (error) {
    if (!(error instanceof LayerSurfaceSizeError)) throw error;
    useUiStore().showToast(S.errors.layerSurfaceTooLarge(error.width, error.height));
    return false;
  }
}

export function activateTab(store: WorkspaceHost, id: DocumentId): void {
  if (id === store.activeDocumentId || !store.documents.has(id)) return;
  useContentAwareFillStore().cancel();
  if (store.filterSession) {
    store.cancelFilter();
    useUiStore().closeDialog();
  }
  store.commitLayerOpacity();
  store.cancelCanvasPointer();
  store.activeDocumentId = id;
  syncActivePath(store);
  store.syncTextStyleFromActiveLayer();
  store.activeView()?.setHostSize(store.hostCssWidth, store.hostCssHeight, store.hostDpr);
  store.bumpView();
  store.refreshCursor();
}

function syncActivePath(store: WorkspaceHost) {
  if (store.toolManager.activeId !== 'pen' || store.toolManager.transforming) return;
  const ctx = store.makeToolContext();
  if (ctx) store.toolManager.penTool()?.sync(ctx);
}

export function requestCloseTab(store: WorkspaceHost, id: DocumentId): void {
  if (
    store.opacityGesture?.documentId === id ||
    store.originGesture?.documentId === id ||
    store.textStyleGesture?.documentId === id
  ) {
    store.commitLayerOpacity();
  }
  const doc = store.documents.get(id);
  if (!doc) return;
  if (!doc.dirty) {
    store.closeDocument(id);
    return;
  }
  const ui = useUiStore();
  ui.askConfirm({
    title: S.tabs.discardTitle,
    message: S.tabs.discardChanges(doc.name),
    onSave: () => {
      store.activateTab(id);
      ui.closeAfterSave = true;
      ui.preferredExportFormat = 'ops';
      ui.openDialog('export');
    },
    onOk: () => store.closeDocument(id),
  });
}

export function closeDocument(store: WorkspaceHost, id: DocumentId): void {
  if (store.activeDocumentId === id) useContentAwareFillStore().cancel();
  if (store.filterSession?.doc.id === id) {
    store.cancelFilter();
    useUiStore().closeDialog();
  }
  const i = store.summaries.findIndex((t) => t.id === id);
  if (i < 0) return;
  if (store.activeDocumentId === id) store.cancelCanvasPointer();
  if (store.opacityGesture?.documentId === id) store.opacityGesture = null;
  if (store.originGesture?.documentId === id) store.originGesture = null;
  if (store.textStyleGesture?.documentId === id) {
    if (store.textStyleGesture.raf) cancelAnimationFrame(store.textStyleGesture.raf);
    store.textStyleGesture = null;
  }
  store.unsubscribers.get(id)?.();
  store.unsubscribers.delete(id);
  store.views.get(id)?.dispose();
  store.views.delete(id);
  store.documents.delete(id);
  discardLayerThumbs(id);
  onDocumentClosed(id);
  store.summaries.splice(i, 1);
  if (store.activeDocumentId === id) {
    const next = store.summaries[Math.min(i, store.summaries.length - 1)];
    if (next) store.activateTab(next.id);
    else {
      store.activeDocumentId = '';
      store.refreshCursor();
    }
  }
}

export function createNewDocument(
  store: WorkspaceHost,
  opts: {
    name: string;
    width: number;
    height: number;
    resolution?: number;
    background: NewDocumentBackground;
    foregroundHex: string;
  },
): void {
  const trimmed = opts.name.trim() || store.suggestedUntitledName;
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
      resolution: opts.resolution,
      baseLayerName: transparent ? S.layers.layerName(1) : S.layers.background,
      nextLayerNumber: transparent ? 2 : 1,
      fill,
    }),
  );
  store.attachDocument(doc);
  if (trimmed === S.tabs.untitled(store.nextUntitled) || opts.name.trim() === '') {
    store.nextUntitled += 1;
  }
}

export async function openFiles(store: WorkspaceHost, files: readonly File[]): Promise<number> {
  const ui = useUiStore();
  let opened = 0;
  for (const file of files) {
    try {
      if (shouldOpenAsOps(file)) {
        const doc = markRaw(await openOpsFile(file));
        store.attachDocument(doc);
        opened += 1;
        continue;
      }
      if (shouldOpenAsPdf(file)) {
        opened += await openPdfFile(file, S.layers.background, (doc) => {
          store.attachDocument(doc);
        });
        continue;
      }
      const doc = markRaw(await openImageFile(file, S.layers.background));
      store.attachDocument(doc);
      opened += 1;
    } catch (err) {
      ui.showToast(importErrorMessage(err, file.name));
    }
  }
  return opened;
}

export function exportRevision(store: WorkspaceHost, id: DocumentId): number | undefined {
  if (store.textStyleGesture?.documentId === id) store.commitTextStyleGesture();
  if (store.originGesture?.documentId === id) store.commitLayerOrigin();
  return store.documents.get(id)?.history.contentRevision;
}

export async function encodeForExport(
  store: WorkspaceHost,
  id: DocumentId,
  opts: { format: ExportFormat; quality: number },
): Promise<EncodedExport> {
  const revision = exportRevision(store, id);
  const doc = store.documents.get(id);
  if (!doc || revision === undefined) throw new Error('no-document');
  const layer = doc.layers[0];
  const preserveProject =
    opts.format !== 'ops' &&
    (doc.layers.length !== 1 ||
      !!doc.workPath ||
      !!doc.groups.length ||
      !!layer?.text ||
      !!layer?.adjustment ||
      !!layer?.mask ||
      !layer?.visible ||
      layer.locked ||
      layer.opacity !== 1 ||
      layer.blendMode !== 'normal');
  const blob = await encodeDocument(doc, opts);
  return { documentId: id, revision, format: opts.format, preserveProject, blob };
}

export function downloadExport(
  file: EncodedExport,
  name: string,
): { filename: string; needsConfirmation: boolean } {
  const filename = exportFileName(name, file.format);
  const dispatched = triggerDownload(file.blob, filename);
  return { filename, needsConfirmation: !dispatched || isEmbeddedFrame() };
}

export function confirmExport(store: WorkspaceHost, file: EncodedExport): void {
  const doc = store.documents.get(file.documentId);
  if (!doc) return;
  if (file.preserveProject) {
    if (doc.dirty) useUiStore().showToast(S.workbench.keep);
    return;
  }
  doc.markClean(file.revision);
  if (useUiStore().closeAfterSave && file.format === 'ops' && !doc.dirty)
    store.closeDocument(doc.id);
}

export function attachDocument(store: WorkspaceHost, doc: Document): void {
  store.documents.set(doc.id, doc);
  const view = markRaw(new DocumentView(doc));
  store.views.set(doc.id, view);
  const refresh = (dirtyLayerId?: LayerId) => {
    syncLayerThumbVersions(doc, dirtyLayerId);
    if (store.transformSession && store.activeDocumentId === doc.id) {
      const ctx = store.makeToolContext();
      if (ctx) store.toolManager.cancelStaleTransform(ctx);
      store.refreshCursor();
    }
    view.syncDocumentSize(doc.width, doc.height);
    store.replaceSummary(doc.id);
    store.viewEpoch += 1;
  };
  let activeLayerId = doc.activeLayerId;
  const off1 = doc.events.on('structure', () => {
    if (store.filterSession?.doc.id === doc.id && store.filterSession.layer.locked) {
      store.cancelFilter();
    }
    if (store.activeDocumentId === doc.id && store.textEditor) {
      const editingLayerId = store.toolManager.textTool()?.editingLayerId;
      if (editingLayerId && doc.layerById(editingLayerId)?.locked) store.cancelToolSession();
    }
    if (doc.activeLayerId !== activeLayerId) {
      activeLayerId = doc.activeLayerId;
      if (store.activeDocumentId === doc.id) store.syncTextStyleFromActiveLayer();
    }
    refresh();
  });
  const off2 = doc.events.on('history', () => {
    refresh();
    if (store.activeDocumentId === doc.id) syncActivePath(store);
  });
  const off3 = doc.events.on('pixels', ({ layerId }) => refresh(layerId));
  const off4 = doc.events.on('selection', refresh);
  const onDraft = () => scheduleDraft(store, doc);
  const offDraft1 = doc.events.on('structure', onDraft);
  const offDraft2 = doc.events.on('pixels', onDraft);
  const offDraft3 = doc.events.on('history', onDraft);
  store.unsubscribers.set(doc.id, () => {
    off1();
    off2();
    off3();
    off4();
    offDraft1();
    offDraft2();
    offDraft3();
  });
  syncLayerThumbVersions(doc);
  store.summaries.push(summaryOf(doc));
  store.activateTab(doc.id);
}

export function replaceSummary(store: WorkspaceHost, id: DocumentId): void {
  const doc = store.documents.get(id);
  const i = store.summaries.findIndex((t) => t.id === id);
  if (!doc || i < 0) return;
  store.summaries.splice(i, 1, summaryOf(doc));
}

export function applyCanvasSize(
  store: WorkspaceHost,
  opts: Omit<CanvasSizeOpts, 'label' | 'foreground'> & { foregroundHex: string },
): boolean {
  store.commitLayerOpacity();
  store.cancelCanvasPointer();
  const doc = store.activeDocument();
  if (!doc) return false;
  return runGeometryEdit(doc, () =>
    canvasSizeCommand(doc, {
      ...opts,
      foreground: hexToRgba(opts.foregroundHex),
      label: S.history.canvasSize,
    }),
  );
}

export function applyImageSize(store: WorkspaceHost, opts: Omit<ImageSizeOpts, 'label'>): boolean {
  store.commitLayerOpacity();
  store.cancelCanvasPointer();
  const doc = store.activeDocument();
  if (!doc) return false;
  return runGeometryEdit(doc, () => imageSizeCommand(doc, { ...opts, label: S.history.imageSize }));
}
