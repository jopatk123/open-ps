import { layersAt } from '../tools/move/hitTestLayer';
import { parseZoomPercent } from '../canvas/Viewport';
import { isGroupFocused } from '../document/groupSession';
import type { Command } from '../document/history/Command';
import type { LivePaint } from '../document/ops/compositeLayers';
import type { Selection } from '../document/Selection';
import { hexToRgba, rgbToHex, type RGBA } from '../lib/color';
import type { Point } from '../lib/geometry';
import { sampleSurface } from '../tools/eyedropper/sample';
import type { ToolContext, ToolPointerEvent } from '../tools/Tool';
import { commitSelection } from './selectionActions';
import { S } from './strings';
import { useContentAwareFillStore } from './stores/contentAwareFill';
import { useShellStore } from './stores/shell';
import { useUiStore } from './stores/ui';
import { viewSummaryOf } from './stores/workspaceSummary';
import { textToolOptionsFromSource } from './textStyleSession';
import type { DocumentView } from './documentView';
import type { LayerDropPreview } from './crossDocumentDrag';
import type { WorkspaceHost } from './workspaceHost';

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

export function bumpView(store: WorkspaceHost): void {
  const doc = store.activeDocument();
  const summary = store.activeSummary;
  if (doc && summary) Object.assign(summary, viewSummaryOf(doc));
  store.viewEpoch += 1;
}

export function setHostSize(
  store: WorkspaceHost,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): void {
  store.hostCssWidth = cssWidth;
  store.hostCssHeight = cssHeight;
  store.hostDpr = dpr > 0 ? dpr : 1;
  const view = store.activeView();
  if (!view) return;
  view.setHostSize(cssWidth, cssHeight, store.hostDpr);
  store.bumpView();
}

export function handleCanvasWheel(
  store: WorkspaceHost,
  e: Parameters<DocumentView['handleWheel']>[0],
): void {
  const view = store.activeView();
  if (!view) return;
  view.handleWheel(e);
  store.bumpView();
}

export function panBy(store: WorkspaceHost, dx: number, dy: number): void {
  const view = store.activeView();
  if (!view) return;
  view.viewport.panBy(dx, dy);
  store.bumpView();
}

export function zoomByStop(store: WorkspaceHost, direction: 1 | -1, around?: Point): void {
  store.activeView()?.viewport.zoomByStop(direction, around);
  store.bumpView();
}

export function zoomByFactor(store: WorkspaceHost, factor: number, around: Point): void {
  const viewport = store.activeView()?.viewport;
  if (!viewport || !Number.isFinite(factor) || factor <= 0 || factor === 1) return;
  viewport.zoomAround(around, viewport.zoom * factor);
  store.bumpView();
}

export function fitToWindow(store: WorkspaceHost): void {
  store.activeView()?.viewport.fitToWindow();
  store.bumpView();
}

export function actualPixels(store: WorkspaceHost): void {
  store.activeView()?.viewport.actualPixels();
  store.bumpView();
}

export function setZoomFromInput(store: WorkspaceHost, text: string): boolean {
  const percent = parseZoomPercent(text);
  if (percent === null) return false;
  store.activeView()?.viewport.setZoomPercent(percent);
  store.bumpView();
  return true;
}

export function paintActiveView(
  store: WorkspaceHost,
  screen: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  overlayOnly = false,
  dropPreview?: LayerDropPreview,
): void {
  const ctx = store.makeToolContext();
  store
    .activeView()
    ?.paint(
      screen,
      overlay,
      ctx ? (g) => store.toolManager.drawOverlay(g, ctx) : undefined,
      overlayOnly,
      dropPreview,
      store.toolManager.selectionPreview(),
    );
}

export function layersAtScreen(store: WorkspaceHost, screen: Point) {
  const view = store.activeView();
  if (!view) return [];
  return Array.from(layersAt(view.doc, view.viewport.toDoc(screen)), (layer) => ({
    id: layer.id,
    name: layer.name,
  }));
}
export function refreshCursor(store: WorkspaceHost): void {
  const ctx = store.makeToolContext();
  const cursor = ctx ? store.toolManager.cursor(ctx) : 'default';
  if (cursor !== store.canvasCursor) {
    store.canvasCursor = cursor;
    store.bumpOverlay();
  }
}

export function tickAnts(store: WorkspaceHost): void {
  store.activeView()?.tickAnts();
  store.overlayEpoch += 1;
}

export function makeToolContext(store: WorkspaceHost): ToolContext | null {
  const doc = store.activeDocument();
  const view = store.activeView();
  if (!doc || !view) return null;
  const shell = useShellStore();
  return {
    doc,
    viewport: view.viewport,
    options: {
      transformLinked: shell.transformLinked,
      transformSnap: shell.transformSnap,
      cropRatio: shell.cropRatio === -1 ? doc.width / doc.height : shell.cropRatio,
      move: { ...shell.toolOptions.move },
      marquee: { ...shell.toolOptions.marquee },
      pen: { ...shell.toolOptions.pen },
      lasso: { ...shell.toolOptions.lasso },
      magicWand: { ...shell.toolOptions.magicWand },
      brush: { ...shell.activeBrush },
      eyedropper: { ...shell.toolOptions.eyedropper },
      clone: { ...shell.toolOptions.clone },
      fill: { ...shell.toolOptions.fill },
      text: { ...shell.toolOptions.text },
    },
    foreground: hexToRgba(shell.foregroundColor),
    spaceDown: shell.spaceDown,
    shiftDown: shell.shiftDown,
    primaryDown: shell.primaryDown,
    precise: shell.precise,
    altDown: shell.altDown && !shell.adjustingBrush,
    hover: store.hoverScreen ? view.viewport.toDoc(store.hoverScreen) : null,
    requestRender: () => store.bumpView(),
    requestOverlay: () => store.bumpOverlay(),
    panBy: (dx, dy) => store.panBy(dx, dy),
    commitSelection: (next: Selection | null, kind) => {
      commitSelection(doc, next, SELECT_LABEL[kind]);
    },
    execute: (cmd: Command) => doc.execute(cmd),
    setWandTolerance: (value) => {
      shell.toolOptions.magicWand.tolerance = value;
    },
    setForeground: (hex: string) => shell.setForeground(hex),
    setLivePaint: (paint: LivePaint | null) => {
      view.livePaint = paint;
    },
    composite: () => view.compositor.composite(),
    sampleColor: (x, y) => store.sampleColor(x, y),
    adjustingBrush: shell.adjustingBrush,
    setBrushPercent: (key, value) => {
      shell.activeBrush[key] = value;
    },
    adjustBrush: (sizeDelta, hardnessDelta) => shell.adjustBrush(sizeDelta, hardnessDelta),
    reportFloodFillError: () => useUiStore().showToast(S.errors.floodFillFailed),
    reportLayerSurfaceTooLarge: (width, height) =>
      useUiStore().showToast(S.errors.layerSurfaceTooLarge(width, height)),
    historyLabel: (kind) => S.history[kind],
    setToolSession: (active) => {
      if (store.toolSession !== active) store.toolSession = active;
      if (!active && store.transformSession) store.transformSession = false;
      const ready = active && (store.toolManager.penTool()?.canCommit() ?? false);
      if (store.penCanSelect !== ready) store.penCanSelect = ready;
    },
    setTextEditor: (session) => {
      store.textEditor = session;
    },
    loadTextStyle: (source) => {
      Object.assign(shell.toolOptions.text, textToolOptionsFromSource(source));
      shell.setForeground(rgbToHex(source.color));
    },
    textLayerName: (content) => textLayerName(content),
    ensureRasterized: (then) => store.ensureRasterized(then),
    selectLayer: (layerId) => store.selectLayer(layerId),
  };
}

export function sampleColor(store: WorkspaceHost, docX: number, docY: number): RGBA | null {
  const doc = store.activeDocument();
  const view = store.activeView();
  const shell = useShellStore();
  if (!doc || !view) return null;
  const size = shell.toolOptions.eyedropper.sampleSize;
  if (shell.toolOptions.eyedropper.sample === 'current') {
    const layer = doc.activeLayer;
    if (!layer) return null;
    const color = sampleSurface(layer.surface, docX - layer.x, docY - layer.y, size);
    if (!color || !layer.mask) return color;
    const lx = Math.floor(docX - layer.x);
    const ly = Math.floor(docY - layer.y);
    if (lx < 0 || ly < 0 || lx >= layer.surface.width || ly >= layer.surface.height) return color;
    color.a = Math.round((color.a * (layer.mask[ly * layer.surface.width + lx] ?? 0)) / 255);
    return color;
  }
  return sampleSurface(view.compositor.composite(), docX, docY, size);
}

export function handleToolKey(store: WorkspaceHost, e: KeyboardEvent): boolean {
  store.syncTool();
  const ctx = store.makeToolContext();
  if (!ctx) return false;
  const handled = store.toolManager.keyDown(e, ctx);
  if (handled) store.refreshCursor();
  return handled;
}

export function handleCanvasHover(store: WorkspaceHost, screen: Point | null): void {
  store.hoverScreen = screen;
  store.refreshCursor();
  store.bumpOverlay();
}

export function handleCanvasPointer(
  store: WorkspaceHost,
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
): boolean {
  store.syncTool();
  if (phase === 'down') {
    store.commitTextStyleGesture();
    store.commitLayerOrigin();
  }
  const ctx = store.makeToolContext();
  if (!ctx) return false;
  const e: ToolPointerEvent = {
    screen: { x: input.screenX, y: input.screenY },
    doc: ctx.viewport.toDoc({ x: input.screenX, y: input.screenY }),
    pressure: input.pressure,
    pen: input.pen,
    buttons: input.buttons,
    shift: input.shift,
    alt: input.alt,
    ctrl: input.ctrl,
    coalesced: (input.coalesced ?? []).map((p) => ({
      ...ctx.viewport.toDoc(p),
      pressure: p.pressure,
    })),
  };
  store.hoverScreen = e.screen;
  store.bumpOverlay();
  if (phase === 'down') {
    if (!ctx.spaceDown) useContentAwareFillStore().cancel();
    if (isGroupFocused(ctx.doc) && !ctx.spaceDown && useShellStore().activeToolId !== 'move') {
      store.refreshCursor();
      return false;
    }
    const captured = store.toolManager.pointerDown(pointerId, e, ctx);
    store.refreshCursor();
    return captured;
  }
  if (phase === 'move') store.toolManager.pointerMove(pointerId, e, ctx);
  else store.toolManager.pointerUp(pointerId, e, ctx);
  store.refreshCursor();
  return false;
}

export function cancelCanvasPointer(store: WorkspaceHost, pointerId?: number): void {
  store.hoverScreen = null;
  const ctx = store.makeToolContext();
  if (pointerId === undefined) store.toolManager.cancel(ctx);
  else store.toolManager.pointerCancel(pointerId, ctx);
  store.refreshCursor();
  store.bumpOverlay();
}

export function syncTool(store: WorkspaceHost): void {
  const shell = useShellStore();
  if (shell.activeToolId !== store.toolManager.activeId) {
    store.commitTextStyleGesture();
    store.commitLayerOrigin();
  }
  store.toolManager.setActive(shell.activeToolId, store.makeToolContext());
  if (shell.activeToolId !== store.toolManager.activeId) {
    shell.setTool(store.toolManager.activeId);
  }
}

export function releaseHand(store: WorkspaceHost): void {
  store.toolManager.releaseHand();
  store.refreshCursor();
}

export function beginFreeTransform(store: WorkspaceHost): void {
  useContentAwareFillStore().cancel();
  store.commitLayerOpacity();
  store.cancelFilter();
  store.syncTool();
  const ctx = store.makeToolContext();
  if (!ctx || !store.toolManager.prepareTransform(ctx)) return;
  const run = () => {
    const ctx = store.makeToolContext();
    if (!ctx) return;
    if (!store.toolManager.beginTransform(ctx)) return;
    store.transformSession = true;
    store.bumpView();
    store.refreshCursor();
  };
  if (!store.confirmRasterization(run, false)) return;
  run();
}

export function commitToolSession(store: WorkspaceHost): void {
  const ctx = store.makeToolContext();
  if (ctx) store.toolManager.commitMode(ctx);
  store.refreshCursor();
}

export function cancelToolSession(store: WorkspaceHost): void {
  const ctx = store.makeToolContext();
  if (ctx) store.toolManager.cancelMode(ctx);
  store.refreshCursor();
}

function textLayerName(content: string): string {
  const line =
    content
      .split('\n')
      .find((part) => part.trim())
      ?.trim() ?? '';
  if (!line) return S.layers.textLayerSample;
  return line.length > 24 ? line.slice(0, 24) : line;
}
