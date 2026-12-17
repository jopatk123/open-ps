import { defaultBrush } from '../../src/tools/brush/options';
import { commitSelection } from '../../src/app/selectionActions';
import { S } from '../../src/app/strings';
import { createViewState, Viewport } from '../../src/canvas/Viewport';
import type { Document } from '../../src/document/Document';
import {
  defaultTextToolOptions,
  type ToolContext,
  type ToolPointerEvent,
} from '../../src/tools/Tool';

export function toolContext(d: Document, extra: Partial<ToolContext> = {}): ToolContext {
  const viewport = new Viewport(createViewState(1), d.width, d.height);
  viewport.setHostSize(d.width, d.height, 1);
  return {
    doc: d,
    viewport,
    options: {
      move: { autoSelect: false, snap: true },
      marquee: {
        mode: 'new',
        shape: 'rect',
        feather: 0,
        style: 'normal',
        ratio: { x: 1, y: 1 },
        size: { x: 100, y: 100 },
      },
      pen: { mode: 'new', feather: 0, antiAlias: true, preview: true },
      lasso: { mode: 'new', polygon: false, feather: 0 },
      magicWand: {
        mode: 'new',
        tolerance: 32,
        contiguous: true,
        antiAlias: true,
        expand: 0,
        allLayers: false,
      },
      brush: { ...defaultBrush(), size: 1, hardness: 100, opacity: 100, maskMode: 'hide' },
      eyedropper: { sampleSize: 'point', sample: 'current' },
      clone: { size: 1, hardness: 100, opacity: 100, aligned: true },
      fill: {
        tolerance: 32,
        contiguous: true,
        antiAlias: true,
        expand: 0,
        allLayers: false,
        opacity: 100,
      },
      text: defaultTextToolOptions('sans-serif', { fontSize: 16 }),
    },
    foreground: { r: 255, g: 0, b: 0, a: 255 },
    spaceDown: false,
    altDown: false,
    hover: null,
    requestRender() {},
    requestOverlay() {},
    panBy() {},
    commitSelection(next, kind) {
      const label =
        kind === 'deselect'
          ? S.history.deselect
          : kind === 'move'
            ? S.history.moveSelection
            : S.history.select;
      commitSelection(d, next, label);
    },
    execute(cmd) {
      d.execute(cmd);
    },
    setForeground() {},
    setLivePaint() {},
    sampleColor() {
      return null;
    },
    adjustBrush() {},
    composite() {
      throw new Error('未提供合成画面');
    },
    reportFloodFillError() {},
    reportLayerSurfaceTooLarge() {},
    historyLabel(kind) {
      return S.history[kind];
    },
    setToolSession() {},
    setTextEditor() {},
    loadTextStyle() {},
    textLayerName(content) {
      return content.split('\n')[0]?.trim() || '文字';
    },
    ensureRasterized() {
      return true;
    },
    selectLayer(layerId) {
      d.selectLayer(layerId);
    },
    ...extra,
  };
}

export function pointer(
  x: number,
  y: number,
  extra: Partial<ToolPointerEvent> = {},
): ToolPointerEvent {
  return {
    doc: { x, y },
    screen: { x, y },
    pressure: 0.5,
    buttons: 1,
    shift: false,
    alt: false,
    ctrl: false,
    coalesced: [],
    ...extra,
  };
}
