/**
 * Workspace：持有 markRaw 的 Document，向 UI 发布响应式摘要。
 */
import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import { formatZoomPercent, parseZoomPercent } from '../../canvas/Viewport';
import { createDocument } from '../../document/createDocument';
import { Document } from '../../document/Document';
import { LayerSurfaceSizeError } from '../../document/ops/canvasGeometry';
import { canvasSizeCommand, type CanvasSizeOpts } from '../../document/ops/canvasSize';
import { imageSizeCommand, type ImageSizeOpts } from '../../document/ops/imageSize';
import { mergeDownCommand, mergeVisibleCommand } from '../../document/ops/merge';
import { rasterizeCommand } from '../../document/ops/rasterize';
import { textLineHeight } from '../../document/ops/renderText';
import { AddLayerCommand } from '../../document/history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../../document/history/commands/RemoveLayerCommand';
import { ReorderLayerCommand } from '../../document/history/commands/ReorderLayerCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../../document/history/commands/SetLayerPropsCommand';
import { Layer, type TextSource } from '../../document/Layer';
import { isEmbeddedFrame, triggerDownload } from '../../export/download';
import { encodeDocument } from '../../export/encode';
import { exportFileName, type ExportFormat } from '../../export/formats';
import { ImportImageError, importImageFile } from '../../export/importImage';
import type { Command } from '../../document/history/Command';
import type { LivePaint } from '../../document/ops/compositeLayers';
import { hexToRgba, rgbToHex, RGBA_WHITE, type RGBA } from '../../lib/color';
import type { Point } from '../../lib/geometry';
import { sampleSurface } from '../../tools/eyedropper/sample';
import type { DocumentId, LayerId } from '../../lib/id';
import type { Selection } from '../../document/Selection';
import { ToolManager } from '../../tools/ToolManager';
import type { TextEditorSession, ToolContext, ToolPointerEvent } from '../../tools/Tool';
import type { DialogId } from '../commands/types';
import { FilterSession, type FilterParams } from '../filterSession';
import { DocumentView } from '../documentView';
import {
  clearSelectedPixels as runClear,
  commitSelection,
  deselect as runDeselect,
  fillWithColor,
  invertSelection as runInvert,
  modifySelection as runModify,
} from '../selectionActions';
import { S } from '../strings';
import { useContentAwareFillStore } from './contentAwareFill';
import { useShellStore } from './shell';
import { useUiStore } from './ui';

const SELECT_LABEL: Record<
  'replace' | 'add' | 'subtract' | 'intersect' | 'move' | 'deselect',
  string
> = {
  replace: S.history.select,
  add: S.history.select,
  subtract: S.history.select,
  intersect: S.history.select,
  move: S.history.moveSelection,
  deselect: S.history.deselect,
};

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
  /** 百分比，如 100、66.67 */
  zoom: number;
  /** 与标签标题一致的缩放文案 */
  zoomLabel: string;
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

export interface TextEditorCss {
  content: string;
  left: number;
  top: number;
  zoom: number;
  align: TextSource['align'];
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  color: string;
}

export interface EncodedExport {
  documentId: DocumentId;
  revision: number;
  format: ExportFormat;
  blob: Blob;
}

type OpacityGesture = { documentId: DocumentId; layerId: LayerId; before: number };

function opacity100(opacity: number): number {
  return Math.max(0, Math.min(100, Math.round(opacity * 100)));
}

function viewSummaryOf(doc: Document): Pick<DocumentSummary, 'title' | 'zoom' | 'zoomLabel'> {
  const zoomLabel = formatZoomPercent(doc.view.zoom);
  const title = S.tabs.title(doc.name, zoomLabel, doc.activeLayer?.name ?? '');
  return {
    zoom: Number(zoomLabel),
    zoomLabel,
    title: doc.dirty ? title + S.tabs.dirtyMark : title,
  };
}

function summaryOf(doc: Document): DocumentSummary {
  return {
    ...viewSummaryOf(doc),
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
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

function runGeometryEdit(doc: Document, createCommand: () => Command | null): boolean {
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

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({
    summaries: [] as DocumentSummary[],
    activeDocumentId: '' as DocumentId | '',
    nextUntitled: 1,
    documents: markRaw(new Map<DocumentId, Document>()),
    views: markRaw(new Map<DocumentId, DocumentView>()),
    unsubscribers: markRaw(new Map<DocumentId, () => void>()),
    opacityGesture: null as OpacityGesture | null,
    viewEpoch: 0,
    overlayEpoch: 0,
    canvasCursor: 'default',
    hostCssWidth: 0,
    hostCssHeight: 0,
    hostDpr: 1,
    toolManager: markRaw(new ToolManager()),
    hoverScreen: null as Point | null,
    toolSession: false,
    penCanSelect: false,
    transformSession: false,
    textEditor: null as TextEditorSession | null,
    filterSession: null as FilterSession | null,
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
    textEditorCss(): TextEditorCss | null {
      const session = this.textEditor;
      if (!session) return null;
      void this.viewEpoch;
      const view = this.activeDocumentId ? this.views.get(this.activeDocumentId) : undefined;
      if (!view) return null;
      const shell = useShellStore();
      const screen = view.viewport.toScreen(session.anchor);
      return {
        content: session.content,
        left: screen.x,
        top: screen.y,
        zoom: view.viewport.zoom,
        align: shell.toolOptions.text.align,
        fontFamily: shell.toolOptions.text.fontFamily,
        fontSize: shell.toolOptions.text.fontSize,
        lineHeight: textLineHeight(shell.toolOptions.text.fontSize),
        color: shell.foregroundColor,
      };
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
      if (id === this.activeDocumentId || !this.documents.has(id)) return;
      useContentAwareFillStore().cancel();
      if (this.filterSession) {
        this.cancelFilter();
        useUiStore().closeDialog();
      }
      this.commitLayerOpacity();
      this.cancelCanvasPointer();
      this.activeDocumentId = id;
      this.activeView()?.setHostSize(this.hostCssWidth, this.hostCssHeight, this.hostDpr);
      this.bumpView();
      this.refreshCursor();
    },

    requestCloseTab(id: DocumentId) {
      if (this.opacityGesture?.documentId === id) this.commitLayerOpacity();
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
      if (this.activeDocumentId === id) useContentAwareFillStore().cancel();
      if (this.filterSession?.doc.id === id) {
        this.cancelFilter();
        useUiStore().closeDialog();
      }
      const i = this.summaries.findIndex((t) => t.id === id);
      if (i < 0) return;
      if (this.activeDocumentId === id) this.cancelCanvasPointer();
      if (this.opacityGesture?.documentId === id) this.opacityGesture = null;
      this.unsubscribers.get(id)?.();
      this.unsubscribers.delete(id);
      this.views.get(id)?.dispose();
      this.views.delete(id);
      this.documents.delete(id);
      this.summaries.splice(i, 1);
      if (this.activeDocumentId === id) {
        const next = this.summaries[Math.min(i, this.summaries.length - 1)];
        if (next) this.activateTab(next.id);
        else {
          this.activeDocumentId = '';
          this.refreshCursor();
        }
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

    async openFiles(files: readonly File[]): Promise<number> {
      const ui = useUiStore();
      let opened = 0;
      for (const file of files) {
        try {
          const doc = markRaw(await importImageFile(file, S.layers.background));
          this.attachDocument(doc);
          opened += 1;
        } catch (err) {
          ui.showToast(importErrorMessage(err, file.name));
        }
      }
      return opened;
    },

    exportRevision(id: DocumentId): number | undefined {
      return this.documents.get(id)?.history.contentRevision;
    },

    async encodeForExport(
      id: DocumentId,
      opts: { format: ExportFormat; quality: number },
    ): Promise<EncodedExport> {
      const doc = this.documents.get(id);
      if (!doc) throw new Error('no-document');
      const revision = doc.history.contentRevision;
      const blob = await encodeDocument(doc, opts);
      return { documentId: id, revision, format: opts.format, blob };
    },

    /** 顶层窗口发出下载请求后可直接记录保存，嵌入环境仍需用户确认。 */
    downloadExport(file: EncodedExport, name: string): boolean {
      const dispatched = triggerDownload(file.blob, exportFileName(name, file.format));
      return dispatched && !isEmbeddedFrame();
    },

    confirmExport(file: EncodedExport) {
      this.documents.get(file.documentId)?.markClean(file.revision);
    },

    attachDocument(doc: Document) {
      this.documents.set(doc.id, doc);
      const view = markRaw(new DocumentView(doc));
      this.views.set(doc.id, view);
      const refresh = () => {
        if (this.transformSession && this.activeDocumentId === doc.id) {
          const ctx = this.makeToolContext();
          if (ctx) this.toolManager.cancelStaleTransform(ctx);
          this.refreshCursor();
        }
        view.syncDocumentSize(doc.width, doc.height);
        this.replaceSummary(doc.id);
        this.viewEpoch += 1;
      };
      const off1 = doc.events.on('structure', refresh);
      const off2 = doc.events.on('history', refresh);
      const off3 = doc.events.on('pixels', refresh);
      const off4 = doc.events.on('selection', refresh);
      this.unsubscribers.set(doc.id, () => {
        off1();
        off2();
        off3();
        off4();
      });
      this.summaries.push(summaryOf(doc));
      this.activateTab(doc.id);
    },

    replaceSummary(id: DocumentId) {
      const doc = this.documents.get(id);
      const i = this.summaries.findIndex((t) => t.id === id);
      if (!doc || i < 0) return;
      this.summaries.splice(i, 1, summaryOf(doc));
    },

    selectLayer(layerId: LayerId) {
      const doc = this.activeDocument();
      if (!doc || doc.activeLayerId === layerId || !doc.layerById(layerId)) return;
      this.commitLayerOpacity();
      doc.selectLayer(layerId);
    },

    toggleVisibility(layerId: LayerId) {
      this.commitLayerOpacity();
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
      this.commitLayerOpacity();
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

    previewLayerOpacity(layerId: LayerId, opacity: number) {
      const doc = this.activeDocument();
      const layer = doc?.layerById(layerId);
      if (!doc || !layer || !Number.isFinite(opacity)) return;
      const next = Math.max(0, Math.min(1, opacity / 100));
      if (next === layer.opacity) return;
      const gesture = this.opacityGesture;
      if (gesture?.documentId !== doc.id || gesture.layerId !== layerId) {
        this.commitLayerOpacity();
        this.opacityGesture = { documentId: doc.id, layerId, before: layer.opacity };
      }
      layer.opacity = next;
      doc.notifyStructure();
    },

    commitLayerOpacity() {
      const gesture = this.opacityGesture;
      if (!gesture) return;
      this.opacityGesture = null;
      const { documentId, layerId, before } = gesture;
      const doc = this.documents.get(documentId);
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
    },

    moveLayer(from: number, to: number) {
      this.commitLayerOpacity();
      const doc = this.activeDocument();
      if (!doc || from === to) return;
      doc.execute(new ReorderLayerCommand({ from, to, label: S.history.reorderLayer }));
    },

    createLayer() {
      this.commitLayerOpacity();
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
      this.commitLayerOpacity();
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
      this.commitLayerOpacity();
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
      this.commitLayerOpacity();
      if (this.transformSession) this.cancelToolSession();
      else if (this.toolManager.activeId === 'crop') this.cancelCrop();
      this.activeDocument()?.undo();
    },
    redo() {
      this.commitLayerOpacity();
      if (this.transformSession) this.cancelToolSession();
      else if (this.toolManager.activeId === 'crop') this.cancelCrop();
      this.activeDocument()?.redo();
    },

    activeView(): DocumentView | undefined {
      return this.activeDocumentId ? this.views.get(this.activeDocumentId) : undefined;
    },

    bumpView() {
      const doc = this.activeDocument();
      const summary = this.activeSummary;
      if (doc && summary) Object.assign(summary, viewSummaryOf(doc));
      this.viewEpoch += 1;
    },

    setHostSize(cssWidth: number, cssHeight: number, dpr: number) {
      this.hostCssWidth = cssWidth;
      this.hostCssHeight = cssHeight;
      this.hostDpr = dpr > 0 ? dpr : 1;
      const view = this.activeView();
      if (!view) return;
      view.setHostSize(cssWidth, cssHeight, this.hostDpr);
      this.bumpView();
    },

    handleCanvasWheel(e: Parameters<DocumentView['handleWheel']>[0]) {
      const view = this.activeView();
      if (!view) return;
      view.handleWheel(e);
      this.bumpView();
    },

    panBy(dx: number, dy: number) {
      const view = this.activeView();
      if (!view) return;
      view.viewport.panBy(dx, dy);
      this.bumpView();
    },

    zoomByStop(direction: 1 | -1, around?: Point) {
      this.activeView()?.viewport.zoomByStop(direction, around);
      this.bumpView();
    },
    zoomIn() {
      this.zoomByStop(1);
    },
    zoomOut() {
      this.zoomByStop(-1);
    },
    fitToWindow() {
      this.activeView()?.viewport.fitToWindow();
      this.bumpView();
    },
    actualPixels() {
      this.activeView()?.viewport.actualPixels();
      this.bumpView();
    },
    setZoomFromInput(text: string): boolean {
      const percent = parseZoomPercent(text);
      if (percent === null) return false;
      this.activeView()?.viewport.setZoomPercent(percent);
      this.bumpView();
      return true;
    },

    paintActiveView(screen: HTMLCanvasElement, overlay: HTMLCanvasElement, overlayOnly = false) {
      const ctx = this.makeToolContext();
      this.activeView()?.paint(
        screen,
        overlay,
        ctx ? (g) => this.toolManager.drawOverlay(g, ctx) : undefined,
        overlayOnly,
      );
    },

    bumpOverlay() {
      this.overlayEpoch += 1;
    },

    refreshCursor() {
      const ctx = this.makeToolContext();
      const cursor = ctx ? this.toolManager.cursor(ctx) : 'default';
      if (cursor !== this.canvasCursor) {
        this.canvasCursor = cursor;
        this.bumpOverlay();
      }
    },

    tickAnts() {
      this.activeView()?.tickAnts();
      this.overlayEpoch += 1;
    },

    makeToolContext(): ToolContext | null {
      const doc = this.activeDocument();
      const view = this.activeView();
      if (!doc || !view) return null;
      const shell = useShellStore();
      return {
        doc,
        viewport: view.viewport,
        options: {
          marquee: { mode: shell.toolOptions.marquee.mode },
          magicWand: { ...shell.toolOptions.magicWand },
          brush: { ...shell.toolOptions.brush },
          eyedropper: { ...shell.toolOptions.eyedropper },
          clone: { ...shell.toolOptions.clone },
          fill: { ...shell.toolOptions.fill },
          text: { ...shell.toolOptions.text },
        },
        foreground: hexToRgba(shell.foregroundColor),
        spaceDown: shell.spaceDown,
        altDown: shell.altDown,
        hover: this.hoverScreen ? view.viewport.toDoc(this.hoverScreen) : null,
        requestRender: () => this.bumpView(),
        requestOverlay: () => this.bumpOverlay(),
        panBy: (dx, dy) => this.panBy(dx, dy),
        commitSelection: (next: Selection | null, kind) => {
          commitSelection(doc, next, SELECT_LABEL[kind]);
        },
        execute: (cmd: Command) => doc.execute(cmd),
        setForeground: (hex: string) => shell.setForeground(hex),
        setLivePaint: (paint: LivePaint | null) => {
          view.livePaint = paint;
        },
        sampleColor: (x, y) => this.sampleColor(x, y),
        adjustBrush: (sizeDelta, hardnessDelta) => shell.adjustBrush(sizeDelta, hardnessDelta),
        reportFloodFillError: () => useUiStore().showToast(S.errors.floodFillFailed),
        reportLayerSurfaceTooLarge: (width, height) =>
          useUiStore().showToast(S.errors.layerSurfaceTooLarge(width, height)),
        historyLabel: (kind) => S.history[kind],
        setToolSession: (active) => {
          if (this.toolSession !== active) this.toolSession = active;
          if (!active && this.transformSession) this.transformSession = false;
          const ready = active && (this.toolManager.penTool()?.canCommit() ?? false);
          if (this.penCanSelect !== ready) this.penCanSelect = ready;
        },
        setTextEditor: (session) => {
          this.textEditor = session;
        },
        loadTextStyle: (source) => {
          shell.toolOptions.text.fontFamily = source.fontFamily;
          shell.toolOptions.text.fontSize = source.fontSizePx;
          shell.toolOptions.text.align = source.align;
          shell.setForeground(rgbToHex(source.color));
        },
        textLayerName: (content) => textLayerName(content),
        ensureRasterized: (then) => this.ensureRasterized(then),
      };
    },

    sampleColor(docX: number, docY: number): RGBA | null {
      const doc = this.activeDocument();
      const view = this.activeView();
      const shell = useShellStore();
      if (!doc || !view) return null;
      const size = shell.toolOptions.eyedropper.sampleSize;
      if (shell.toolOptions.eyedropper.sample === 'current') {
        const layer = doc.activeLayer;
        if (!layer) return null;
        return sampleSurface(layer.surface, docX - layer.x, docY - layer.y, size);
      }
      return sampleSurface(view.compositor.composite(), docX, docY, size);
    },

    handleToolKey(e: KeyboardEvent): boolean {
      this.syncTool();
      const ctx = this.makeToolContext();
      if (!ctx) return false;
      const handled = this.toolManager.keyDown(e, ctx);
      if (handled) this.refreshCursor();
      return handled;
    },

    handleCanvasHover(screen: Point | null) {
      this.hoverScreen = screen;
      this.refreshCursor();
      this.bumpOverlay();
    },

    handleCanvasPointer(
      phase: 'down' | 'move' | 'up',
      pointerId: number,
      input: {
        screenX: number;
        screenY: number;
        pressure: number;
        buttons: number;
        shift: boolean;
        alt: boolean;
        ctrl: boolean;
        coalesced?: Point[];
      },
    ): boolean {
      this.syncTool();
      const ctx = this.makeToolContext();
      if (!ctx) return false;
      const e: ToolPointerEvent = {
        screen: { x: input.screenX, y: input.screenY },
        doc: ctx.viewport.toDoc({ x: input.screenX, y: input.screenY }),
        pressure: input.pressure,
        buttons: input.buttons,
        shift: input.shift,
        alt: input.alt,
        ctrl: input.ctrl,
        coalesced: (input.coalesced ?? []).map((p) => ctx.viewport.toDoc(p)),
      };
      this.hoverScreen = e.screen;
      this.bumpOverlay();
      if (phase === 'down') {
        if (!ctx.spaceDown) useContentAwareFillStore().cancel();
        const captured = this.toolManager.pointerDown(pointerId, e, ctx);
        this.refreshCursor();
        return captured;
      }
      if (phase === 'move') this.toolManager.pointerMove(pointerId, e, ctx);
      else this.toolManager.pointerUp(pointerId, e, ctx);
      this.refreshCursor();
      return false;
    },

    cancelCanvasPointer() {
      this.hoverScreen = null;
      this.toolManager.cancel(this.makeToolContext());
      this.refreshCursor();
      this.bumpOverlay();
    },

    syncTool() {
      const shell = useShellStore();
      this.toolManager.setActive(shell.activeToolId, this.makeToolContext());
      if (shell.activeToolId !== this.toolManager.activeId) {
        shell.setTool(this.toolManager.activeId);
      }
    },

    releaseHand() {
      this.toolManager.releaseHand();
      this.refreshCursor();
    },

    deselect() {
      const doc = this.activeDocument();
      if (doc) runDeselect(doc);
    },
    invertSelection() {
      const doc = this.activeDocument();
      if (doc) runInvert(doc);
    },
    modifySelection(op: 'expand' | 'contract', px: number) {
      const doc = this.activeDocument();
      if (doc) runModify(doc, op, px);
    },
    clearSelectedPixels() {
      if (!this.activeDocument()?.selection) return;
      const run = () => {
        const doc = this.activeDocument();
        if (doc) runClear(doc);
      };
      if (!this.ensureRasterized(run)) return;
      run();
    },
    fillForeground() {
      const run = () => {
        const doc = this.activeDocument();
        if (!doc) return;
        fillWithColor(doc, hexToRgba(useShellStore().foregroundColor));
      };
      if (!this.ensureRasterized(run)) return;
      run();
    },

    rasterizeActiveLayer() {
      const doc = this.activeDocument();
      const layer = doc?.activeLayer;
      if (!doc || !layer) return;
      const cmd = rasterizeCommand(layer, S.history.rasterize);
      if (cmd) doc.execute(cmd);
    },

    confirmRasterization(then: () => void, rasterize: boolean): boolean {
      const doc = this.activeDocument();
      const layer = doc?.activeLayer;
      if (!doc || !layer?.isText) return true;
      const revision = doc.history.revision;
      useUiStore().askConfirm({
        title: S.dialogs.rasterize.title,
        message: S.dialogs.rasterize.message,
        onOk: () => {
          if (
            this.activeDocument() !== doc ||
            doc.activeLayer !== layer ||
            doc.history.revision !== revision
          ) {
            return;
          }
          if (rasterize) this.rasterizeActiveLayer();
          then();
        },
      });
      return false;
    },

    ensureRasterized(then: () => void): boolean {
      return this.confirmRasterization(then, true);
    },

    startContentAwareFill() {
      const run = () => {
        this.commitLayerOpacity();
        this.cancelCanvasPointer();
        this.cancelToolSession();
        const doc = this.activeDocument();
        if (doc) void useContentAwareFillStore().run(doc);
      };
      if (this.confirmRasterization(run, false)) run();
    },

    openFilter(id: Extract<DialogId, 'gaussianBlur' | 'sharpen'>) {
      const open = () => useUiStore().openDialog(id);
      // FilterSession 在提交像素补丁时移除文字元数据，并随同一条记录撤销。
      if (!this.confirmRasterization(open, false)) return;
      open();
    },

    updateTextDraft(content: string) {
      const ctx = this.makeToolContext();
      if (ctx) this.toolManager.textTool()?.setContent(content, ctx);
    },

    mergeDown() {
      this.commitLayerOpacity();
      this.cancelCanvasPointer();
      const doc = this.activeDocument();
      if (!doc) return;
      runGeometryEdit(doc, () => mergeDownCommand(doc, S.history.mergeDown));
    },

    mergeVisible() {
      this.commitLayerOpacity();
      const doc = this.activeDocument();
      if (!doc || doc.layers.length < 2 || !doc.layers.some((l) => l.visible)) return;
      const hidden = doc.layers.some((l) => !l.visible);
      const run = () => {
        if (this.activeDocument() !== doc) return;
        this.cancelCanvasPointer();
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
    },

    applyCanvasSize(
      opts: Omit<CanvasSizeOpts, 'label' | 'foreground'> & { foregroundHex: string },
    ) {
      this.commitLayerOpacity();
      this.cancelCanvasPointer();
      const doc = this.activeDocument();
      if (!doc) return false;
      return runGeometryEdit(doc, () =>
        canvasSizeCommand(doc, {
          ...opts,
          foreground: hexToRgba(opts.foregroundHex),
          label: S.history.canvasSize,
        }),
      );
    },

    applyImageSize(opts: Omit<ImageSizeOpts, 'label'>) {
      this.commitLayerOpacity();
      this.cancelCanvasPointer();
      const doc = this.activeDocument();
      if (!doc) return false;
      return runGeometryEdit(doc, () =>
        imageSizeCommand(doc, { ...opts, label: S.history.imageSize }),
      );
    },

    duplicateLayerTo(opts: { name: string; targetId: DocumentId | 'new' }) {
      this.commitLayerOpacity();
      const srcDoc = this.activeDocument();
      const src = srcDoc?.activeLayer;
      if (!srcDoc || !src) return;
      const name = opts.name.trim() || src.name + S.layers.copySuffix;
      const copy = src.clone(name);
      if (opts.targetId === 'new') {
        const doc = markRaw(
          new Document({
            name: this.suggestedUntitledName,
            width: srcDoc.width,
            height: srcDoc.height,
            layers: [copy],
            activeLayerId: copy.id,
            nextLayerNumber: Math.max(srcDoc.nextLayerNumber, 2),
          }),
        );
        this.attachDocument(doc);
        this.nextUntitled += 1;
        return;
      }
      const target = this.documents.get(opts.targetId);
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
    },

    beginFreeTransform() {
      useContentAwareFillStore().cancel();
      this.commitLayerOpacity();
      this.cancelFilter();
      this.syncTool();
      const ctx = this.makeToolContext();
      if (!ctx || !this.toolManager.prepareTransform(ctx)) return;
      const run = () => {
        const ctx = this.makeToolContext();
        if (!ctx) return;
        if (!this.toolManager.beginTransform(ctx)) return;
        this.transformSession = true;
        this.bumpView();
        this.refreshCursor();
      };
      if (!this.confirmRasterization(run, false)) return;
      run();
    },

    commitCrop() {
      this.commitToolSession();
    },

    cancelCrop() {
      this.cancelToolSession();
    },

    commitToolSession() {
      const ctx = this.makeToolContext();
      if (ctx) this.toolManager.commitMode(ctx);
      this.refreshCursor();
    },

    cancelToolSession() {
      const ctx = this.makeToolContext();
      if (ctx) this.toolManager.cancelMode(ctx);
      this.refreshCursor();
    },

    beginFilter(): boolean {
      useContentAwareFillStore().cancel();
      this.cancelFilter();
      this.commitLayerOpacity();
      this.cancelCanvasPointer();
      const doc = this.activeDocument();
      const layer = doc?.activeLayer;
      if (!doc || !layer) return false;
      this.filterSession = markRaw(new FilterSession(doc, layer));
      return true;
    },

    cancelFilter() {
      this.filterSession?.dispose();
      this.filterSession = null;
    },

    restoreFilterPreview() {
      this.filterSession?.dispose();
    },

    async previewFilter(params: FilterParams, onProgress?: (value: number) => void): Promise<void> {
      const session = this.filterSession;
      if (!session) return;
      try {
        await session.preview(params, this.views.get(session.doc.id)?.viewport, onProgress);
      } catch {
        if (this.filterSession === session) useUiStore().showToast(S.errors.filterFailed);
      }
    },

    async commitFilter(
      params: FilterParams,
      onProgress?: (value: number) => void,
    ): Promise<boolean> {
      const session = this.filterSession;
      if (!session) return false;
      const label = params.kind === 'gaussianBlur' ? S.history.gaussianBlur : S.history.sharpen;
      try {
        const ok = await session.commit(params, label, onProgress);
        if (this.filterSession !== session) return false;
        if (ok) this.filterSession = null;
        return ok;
      } catch {
        if (this.filterSession === session) useUiStore().showToast(S.errors.filterFailed);
        return false;
      }
    },
  },
});

function textLayerName(content: string): string {
  const line =
    content
      .split('\n')
      .find((part) => part.trim())
      ?.trim() ?? '';
  if (!line) return S.layers.textLayerSample;
  return line.length > 24 ? line.slice(0, 24) : line;
}

function importErrorMessage(err: unknown, fileName: string): string {
  if (err instanceof ImportImageError) {
    if (err.code === 'invalid-size') {
      return S.errors.imageTooLarge(err.width ?? 0, err.height ?? 0);
    }
    if (err.code === 'too-many-pixels') {
      return S.errors.tooManyPixels(err.width ?? 0, err.height ?? 0);
    }
    if (err.code === 'unsupported') return S.errors.unsupportedFile(fileName);
    if (err.code === 'decode') return S.errors.decodeFailed(fileName);
  }
  return S.errors.decodeFailed(fileName);
}
