/**
 * Workspace：持有 markRaw 的 Document，向 UI 发布响应式摘要。
 * 文档生命周期、图层动作与画布会话分别外提，本文件只保留状态与薄入口。
 */
import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import type { Document } from '../../document/Document';
import { BLEND_MODE_GROUPS, type BlendMode } from '../../document/ops/blendModes';
import type { CanvasSizeOpts } from '../../document/ops/canvasSize';
import type { ImageSizeOpts } from '../../document/ops/imageSize';
import type { PixelBlock } from '../../document/surface';
import type { ExportFormat } from '../../export/formats';
import { hexToRgba } from '../../lib/color';
import type { Point } from '../../lib/geometry';
import type { DocumentId, GroupId, LayerId } from '../../lib/id';
import type { TextEditorSession, TextToolOptions } from '../../tools/Tool';
import type { TransformEdit } from '../../tools/transform/parameters';
import { ToolManager } from '../../tools/ToolManager';
import {
  actualPixels as runActualPixels,
  beginFreeTransform as runBeginFreeTransform,
  bumpView as runBumpView,
  cancelCanvasPointer as runCancelCanvasPointer,
  cancelToolSession as runCancelToolSession,
  commitToolSession as runCommitToolSession,
  fitToWindow as runFitToWindow,
  handleCanvasHover as runHandleCanvasHover,
  handleCanvasPointer as runHandleCanvasPointer,
  handleCanvasWheel as runHandleCanvasWheel,
  handleToolKey as runHandleToolKey,
  makeToolContext as runMakeToolContext,
  paintActiveView as runPaintActiveView,
  panBy as runPanBy,
  refreshCursor as runRefreshCursor,
  releaseHand as runReleaseHand,
  sampleColor as runSampleColor,
  setHostSize as runSetHostSize,
  setZoomFromInput as runSetZoomFromInput,
  syncTool as runSyncTool,
  tickAnts as runTickAnts,
  zoomByFactor as runZoomByFactor,
  zoomByStop as runZoomByStop,
} from '../canvasSession';
import {
  activateTab as runActivateTab,
  applyCanvasSize as runApplyCanvasSize,
  applyImageSize as runApplyImageSize,
  attachDocument as runAttachDocument,
  closeDocument as runCloseDocument,
  confirmExport as runConfirmExport,
  createNewDocument as runCreateNewDocument,
  downloadExport as runDownloadExport,
  encodeForExport as runEncodeForExport,
  exportRevision as runExportRevision,
  openFiles as runOpenFiles,
  replaceSummary as runReplaceSummary,
  requestCloseTab as runRequestCloseTab,
  type EncodedExport,
  type NewDocumentBackground,
} from '../documentLifecycle';
import type { DocumentView } from '../documentView';
import type { LayerDropPreview } from '../crossDocumentDrag';
import {
  FilterSession,
  filterHistoryLabel,
  type FilterDialogKind,
  type FilterParams,
} from '../filterSession';
import {
  commitLayerOpacity as runCommitLayerOpacity,
  confirmRasterization as runConfirmRasterization,
  bringLayerToFront as runBringLayerToFront,
  createLayer as runCreateLayer,
  deleteLayer as runDeleteLayer,
  dropSelectedLayers as runDropSelectedLayers,
  duplicateLayer as runDuplicateLayer,
  duplicateLayerTo as runDuplicateLayerTo,
  mergeDown as runMergeDown,
  mergeVisible as runMergeVisible,
  stampVisible as runStampVisible,
  moveLayer as runMoveLayer,
  sendLayerToBack as runSendLayerToBack,
  previewLayerOpacity as runPreviewLayerOpacity,
  previewLayerOrigin as runPreviewLayerOrigin,
  commitLayerOrigin as runCommitLayerOrigin,
  LAYER_ORIGIN_MIN,
  LAYER_ORIGIN_MAX,
  rasterizeActiveLayer as runRasterizeActiveLayer,
  renameLayer as runRenameLayer,
  selectLayer as runSelectLayer,
  setLayerBlendMode as runSetLayerBlendMode,
  toggleLayerLock as runToggleLayerLock,
  toggleVisibility as runToggleVisibility,
  type LayerSelectMode,
} from '../layerActions';
import {
  createMaskFromPath as runCreateMaskFromPath,
  createMaskFromSelection as runCreateMaskFromSelection,
  focusLayerMask as runFocusLayerMask,
  invertActiveMask as runInvertActiveMask,
} from '../maskActions';
import {
  groupSelectedLayers as runGroupSelectedLayers,
  renameGroup as runRenameGroup,
  selectGroup as runSelectGroup,
  toggleCollapsed as runToggleCollapsed,
  toggleGroupVisibility as runToggleGroupVisibility,
  ungroupCurrent as runUngroupCurrent,
} from '../groupActions';
import {
  copyActiveLayer as runCopy,
  createDocumentFromClipboardPixels as runCreateDocumentFromClipboardPixels,
  cutActiveLayer as runCut,
  duplicateSelectedPixels as runDuplicateSelectedPixels,
  newFromClipboard as runNewFromClipboard,
  paste as runPaste,
  pasteFromEvent as runPasteFromEvent,
} from '../clipboardActions';
import {
  clearSelectedPixels as runClear,
  deselect as runDeselect,
  featherCurrentSelection as runFeather,
  fillWithColor,
  invertSelection as runInvert,
  modifySelection as runModify,
  selectAll as runSelectAll,
} from '../selectionActions';
import { S } from '../strings';
import {
  applyTextColor as runApplyTextColor,
  commitTextStyleGesture as runCommitTextStyleGesture,
  patchTextStyle as runPatchTextStyle,
  resetCharacterStyle as runResetCharacterStyle,
  syncTextStyleFromActiveLayer as runSyncTextStyleFromActiveLayer,
} from '../textStyleActions';
import { buildTextEditorCss, type TextEditorCss, type TextStyleGesture } from '../textStyleSession';
import { useContentAwareFillStore } from './contentAwareFill';
import { useShellStore } from './shell';
import { useUiStore } from './ui';
import type { DocumentSummary, LayerSummary } from './workspaceSummary';
import type { OpacityGesture, OriginGesture } from '../workspaceHost';

export { LAYER_ORIGIN_MIN, LAYER_ORIGIN_MAX };

export type { DocumentSummary, LayerSummary } from './workspaceSummary';
export { BLEND_MODE_GROUPS, type BlendMode };
export type { EncodedExport, NewDocumentBackground };
export type { TextEditorCss };

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({
    summaries: [] as DocumentSummary[],
    activeDocumentId: '' as DocumentId | '',
    nextUntitled: 1,
    documents: markRaw(new Map<DocumentId, Document>()),
    views: markRaw(new Map<DocumentId, DocumentView>()),
    unsubscribers: markRaw(new Map<DocumentId, () => void>()),
    opacityGesture: null as OpacityGesture | null,
    originGesture: null as OriginGesture | null,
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
    textStyleGesture: null as TextStyleGesture | null,
  }),

  getters: {
    transformParameters(state) {
      if (!state.transformSession) return null;
      void state.viewEpoch;
      const mode = state.toolManager.transformMode;
      return mode && { box: mode.box, source: mode.sourceRect };
    },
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
      return buildTextEditorCss(
        session,
        view.viewport,
        shell.toolOptions.text,
        shell.foregroundColor,
      );
    },
  },

  actions: {
    documentOf(id: DocumentId) {
      return this.documents.get(id);
    },
    activeDocument() {
      return this.activeDocumentId ? this.documents.get(this.activeDocumentId) : undefined;
    },
    activeView() {
      return this.activeDocumentId ? this.views.get(this.activeDocumentId) : undefined;
    },

    activateTab(id: DocumentId) {
      runActivateTab(this, id);
    },
    requestCloseTab(id: DocumentId) {
      runRequestCloseTab(this, id);
    },
    closeDocument(id: DocumentId) {
      runCloseDocument(this, id);
    },
    createNewDocument(opts: {
      name: string;
      width: number;
      height: number;
      background: NewDocumentBackground;
      foregroundHex: string;
    }) {
      runCreateNewDocument(this, opts);
    },
    createDocumentFromClipboard(name?: string) {
      return runNewFromClipboard(this, name);
    },
    createDocumentFromClipboardPixels(pixels: PixelBlock, name: string) {
      return runCreateDocumentFromClipboardPixels(this, pixels, name);
    },
    openFiles(files: readonly File[]) {
      return runOpenFiles(this, files);
    },
    exportRevision(id: DocumentId) {
      return runExportRevision(this, id);
    },
    encodeForExport(id: DocumentId, opts: { format: ExportFormat; quality: number }) {
      return runEncodeForExport(this, id, opts);
    },
    downloadExport(file: EncodedExport, name: string) {
      return runDownloadExport(file, name);
    },
    confirmExport(file: EncodedExport) {
      runConfirmExport(this, file);
    },
    attachDocument(doc: Document) {
      runAttachDocument(this, doc);
    },
    replaceSummary(id: DocumentId) {
      runReplaceSummary(this, id);
    },

    selectLayer(layerId: LayerId, mode: LayerSelectMode = 'exclusive') {
      runSelectLayer(this, layerId, mode);
    },
    selectGroup(groupId: GroupId) {
      runSelectGroup(this, groupId);
    },
    toggleGroupCollapsed(groupId: GroupId) {
      runToggleCollapsed(this, groupId);
    },
    toggleGroupVisibility(groupId: GroupId) {
      runToggleGroupVisibility(this, groupId);
    },
    renameGroup(groupId: GroupId, name: string) {
      runRenameGroup(this, groupId, name);
    },
    groupSelectedLayers() {
      runGroupSelectedLayers(this);
    },
    ungroupCurrent() {
      runUngroupCurrent(this);
    },
    focusLayerMask(layerId: LayerId) {
      runFocusLayerMask(this, layerId);
    },
    createMaskFromPath() {
      runCreateMaskFromPath(this);
    },
    createMaskFromSelection() {
      runCreateMaskFromSelection(this);
    },
    invertActiveMask() {
      runInvertActiveMask(this);
    },
    toggleVisibility(layerId: LayerId) {
      runToggleVisibility(this, layerId);
    },
    toggleLayerLock(layerId: LayerId) {
      runToggleLayerLock(this, layerId);
    },
    renameLayer(layerId: LayerId, name: string) {
      runRenameLayer(this, layerId, name);
    },
    setLayerBlendMode(layerId: LayerId, blendMode: BlendMode) {
      runSetLayerBlendMode(this, layerId, blendMode);
    },
    previewLayerOpacity(layerId: LayerId, opacity: number) {
      runPreviewLayerOpacity(this, layerId, opacity);
    },
    commitLayerOpacity() {
      runCommitLayerOpacity(this);
    },
    previewLayerOrigin(axis: 'x' | 'y', value: number) {
      runPreviewLayerOrigin(this, axis, value);
    },
    commitLayerOrigin() {
      runCommitLayerOrigin(this);
    },
    moveLayer(from: number, to: number) {
      runMoveLayer(this, from, to);
    },
    dropSelectedLayers(displayInsertAt: number) {
      runDropSelectedLayers(this, displayInsertAt);
    },
    bringLayerToFront(layerId: LayerId) {
      runBringLayerToFront(this, layerId);
    },
    sendLayerToBack(layerId: LayerId) {
      runSendLayerToBack(this, layerId);
    },
    createLayer() {
      runCreateLayer(this);
    },
    duplicateLayer(layerId: LayerId) {
      runDuplicateLayer(this, layerId);
    },
    duplicateActiveLayer() {
      const doc = this.activeDocument();
      if (!doc) return;
      if (doc.selection && !doc.activeLayer?.adjustment) runDuplicateSelectedPixels(this);
      else this.duplicateLayer(doc.activeLayerId);
    },
    deleteLayer(layerId: LayerId) {
      runDeleteLayer(this, layerId);
    },
    rasterizeActiveLayer() {
      runRasterizeActiveLayer(this);
    },
    confirmRasterization(then: () => void, rasterize: boolean): boolean {
      return runConfirmRasterization(this, then, rasterize);
    },
    ensureRasterized(then: () => void): boolean {
      return this.confirmRasterization(then, true);
    },
    mergeDown() {
      runMergeDown(this);
    },
    mergeVisible() {
      runMergeVisible(this);
    },
    stampVisible() {
      runStampVisible(this);
    },
    applyCanvasSize(
      opts: Omit<CanvasSizeOpts, 'label' | 'foreground'> & { foregroundHex: string },
    ) {
      return runApplyCanvasSize(this, opts);
    },
    applyImageSize(opts: Omit<ImageSizeOpts, 'label'>) {
      return runApplyImageSize(this, opts);
    },
    duplicateLayerTo(opts: { name: string; targetId: DocumentId | 'new' }) {
      runDuplicateLayerTo(this, opts);
    },

    undo() {
      this.commitLayerOpacity();
      if (this.transformSession) this.cancelToolSession();
      else if (this.toolManager.activeId === 'crop') this.cancelCrop();
      this.activeDocument()?.undo();
      this.syncTextStyleFromActiveLayer();
    },
    redo() {
      this.commitLayerOpacity();
      if (this.transformSession) this.cancelToolSession();
      else if (this.toolManager.activeId === 'crop') this.cancelCrop();
      this.activeDocument()?.redo();
      this.syncTextStyleFromActiveLayer();
    },

    bumpView() {
      runBumpView(this);
    },
    setHostSize(cssWidth: number, cssHeight: number, dpr: number) {
      runSetHostSize(this, cssWidth, cssHeight, dpr);
    },
    handleCanvasWheel(e: Parameters<DocumentView['handleWheel']>[0]) {
      runHandleCanvasWheel(this, e);
    },
    panBy(dx: number, dy: number) {
      runPanBy(this, dx, dy);
    },
    zoomByStop(direction: 1 | -1, around?: Point) {
      runZoomByStop(this, direction, around);
    },
    zoomByFactor(factor: number, around: Point) {
      runZoomByFactor(this, factor, around);
    },
    zoomIn() {
      this.zoomByStop(1);
    },
    zoomOut() {
      this.zoomByStop(-1);
    },
    fitToWindow() {
      runFitToWindow(this);
    },
    actualPixels() {
      runActualPixels(this);
    },
    setZoomFromInput(text: string) {
      return runSetZoomFromInput(this, text);
    },
    paintActiveView(
      screen: HTMLCanvasElement,
      overlay: HTMLCanvasElement,
      overlayOnly = false,
      dropPreview?: LayerDropPreview,
    ) {
      runPaintActiveView(this, screen, overlay, overlayOnly, dropPreview);
    },
    toggleSelectionMask() {
      const view = this.activeView();
      if (!view) return;
      view.showSelectionMask = !view.showSelectionMask;
      this.bumpOverlay();
    },
    bumpOverlay() {
      this.overlayEpoch += 1;
    },
    refreshCursor() {
      runRefreshCursor(this);
    },
    tickAnts() {
      runTickAnts(this);
    },
    makeToolContext() {
      return runMakeToolContext(this);
    },
    sampleColor(docX: number, docY: number) {
      return runSampleColor(this, docX, docY);
    },
    handleToolKey(e: KeyboardEvent) {
      return runHandleToolKey(this, e);
    },
    handleCanvasHover(screen: Point | null) {
      runHandleCanvasHover(this, screen);
    },
    handleCanvasPointer(
      phase: 'down' | 'move' | 'up',
      pointerId: number,
      input: {
        screenX: number;
        screenY: number;
        pressure: number;
        pen?: boolean;
        buttons: number;
        shift: boolean;
        alt: boolean;
        ctrl: boolean;
        coalesced?: (Point & { pressure?: number })[];
      },
    ) {
      return runHandleCanvasPointer(this, phase, pointerId, input);
    },
    cancelCanvasPointer(pointerId?: number) {
      runCancelCanvasPointer(this, pointerId);
    },
    syncTool() {
      runSyncTool(this);
    },
    releaseHand() {
      runReleaseHand(this);
    },

    copy() {
      runCopy(this);
    },
    cut() {
      runCut(this);
    },
    paste() {
      return runPaste(this);
    },
    pasteFromEvent(event: ClipboardEvent) {
      return runPasteFromEvent(this, event);
    },
    selectAll() {
      const doc = this.activeDocument();
      if (doc) runSelectAll(doc);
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
    featherSelection(radiusPx: number) {
      const doc = this.activeDocument();
      if (doc) runFeather(doc, radiusPx);
    },
    clearSelectedPixels() {
      const layer = this.activeDocument()?.activeLayer;
      if (!this.activeDocument()?.selection || layer?.locked) return;
      const run = () => {
        const doc = this.activeDocument();
        if (doc) runClear(doc);
      };
      if (!this.ensureRasterized(run)) return;
      run();
    },
    fillForeground() {
      if (this.activeDocument()?.activeLayer?.locked) return;
      const run = () => {
        const doc = this.activeDocument();
        if (!doc) return;
        fillWithColor(doc, hexToRgba(useShellStore().foregroundColor));
      };
      if (!this.ensureRasterized(run)) return;
      run();
    },

    startContentAwareFill() {
      if (this.activeDocument()?.activeLayer?.locked) return;
      const run = () => {
        this.commitLayerOpacity();
        this.cancelCanvasPointer();
        this.cancelToolSession();
        const doc = this.activeDocument();
        if (doc) void useContentAwareFillStore().run(doc);
      };
      if (this.confirmRasterization(run, false)) run();
    },
    openFilter(id: FilterDialogKind) {
      if (this.activeDocument()?.activeLayer?.locked) return;
      const open = () => useUiStore().openDialog(id);
      if (!this.confirmRasterization(open, false)) return;
      open();
    },
    applyColorAdjust(kind: 'desaturate' | 'invert') {
      if (this.activeDocument()?.activeLayer?.locked) return;
      const run = () => {
        void (async () => {
          if (!this.beginFilter()) return;
          const session = this.filterSession;
          const ok = await this.commitFilter({ kind });
          if (!ok && this.filterSession === session) this.cancelFilter();
        })();
      };
      if (!this.confirmRasterization(run, false)) return;
      run();
    },

    editTextLayer(id: LayerId) {
      const layer = this.activeDocument()?.layerById(id);
      if (!layer?.text || layer.locked || this.toolSession) return;
      useShellStore().setTool('text');
      this.syncTool();
      this.selectLayer(id);
      const ctx = this.makeToolContext();
      if (ctx && this.toolManager.activeId === 'text')
        this.toolManager.textTool()?.beginEdit(layer, ctx);
    },
    updateTextDraft(content: string) {
      const ctx = this.makeToolContext();
      if (ctx) this.toolManager.textTool()?.setContent(content, ctx);
    },
    syncTextStyleFromActiveLayer() {
      runSyncTextStyleFromActiveLayer(this);
    },
    patchTextStyle(patch: Partial<TextToolOptions>, gesture = false, color?: string) {
      runPatchTextStyle(this, patch, gesture, color);
    },
    resetCharacterStyle() {
      runResetCharacterStyle(this);
    },
    applyTextColor(hex: string) {
      runApplyTextColor(this, hex);
    },
    commitTextStyleGesture() {
      runCommitTextStyleGesture(this);
    },

    commitTransformAt(screen: Point) {
      const ctx = this.makeToolContext();
      if (ctx && this.toolManager.transformMode?.canDoubleClick(screen, ctx))
        this.commitToolSession();
    },
    editTransform(edit: TransformEdit) {
      const ctx = this.makeToolContext();
      if (ctx) this.toolManager.transformMode?.edit(edit, ctx);
    },
    beginFreeTransform() {
      runBeginFreeTransform(this);
    },
    commitCrop() {
      this.commitToolSession();
    },
    cancelCrop() {
      this.cancelToolSession();
    },
    commitToolSession() {
      runCommitToolSession(this);
    },
    cancelToolSession() {
      runCancelToolSession(this);
    },

    beginFilter(): boolean {
      useContentAwareFillStore().cancel();
      this.cancelFilter();
      this.commitLayerOpacity();
      this.cancelCanvasPointer();
      const doc = this.activeDocument();
      const layer = doc?.activeLayer;
      if (!doc || !layer || layer.adjustment || layer.locked) return false;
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
    async previewFilter(params: FilterParams, onProgress?: (value: number) => void) {
      const session = this.filterSession;
      if (!session) return;
      try {
        await session.preview(params, this.views.get(session.doc.id)?.viewport, onProgress);
      } catch {
        if (this.filterSession === session) useUiStore().showToast(S.errors.filterFailed);
      }
    },
    async commitFilter(params: FilterParams, onProgress?: (value: number) => void) {
      const session = this.filterSession;
      if (!session) return false;
      const label = filterHistoryLabel(params);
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
