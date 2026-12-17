import type { BrushOptions } from './brush/options';
import type { Surface } from '../document/surface';
import type { LivePaint } from '../document/ops/compositeLayers';
import type { Viewport } from '../canvas/Viewport';
import type { Command } from '../document/history/Command';
import type { Document } from '../document/Document';
import type { LayerId } from '../lib/id';
import { defaultEffects, type TextEffects } from '../document/textEffects';
import type { TextSource } from '../document/Layer';
import type { Selection } from '../document/Selection';
import type { RGBA } from '../lib/color';
import type { Point } from '../lib/geometry';

export type ToolId =
  | 'move'
  | 'marquee'
  | 'lasso'
  | 'magicWand'
  | 'crop'
  | 'brush'
  | 'eraser'
  | 'eyedropper'
  | 'pen'
  | 'clone'
  | 'fill'
  | 'text';

export type MarqueeMode = 'new' | 'add' | 'subtract' | 'intersect';
export type MarqueeShape = 'rect' | 'ellipse';
export type SampleSize = 'point' | 'average3';
export type SampleSource = 'all' | 'current';

export interface ToolOptionsSnapshot {
  transformLinked?: boolean;
  transformSnap?: boolean;
  cropRatio?: number;
  move: { autoSelect: boolean; snap: boolean };
  marquee: {
    mode: MarqueeMode;
    shape: MarqueeShape;
    feather: number;
    style: 'normal' | 'ratio' | 'fixed';
    ratio: Point;
    size: Point;
  };
  pen: { mode: MarqueeMode; feather: number; antiAlias: boolean; preview: boolean };
  lasso: { mode: MarqueeMode; polygon: boolean; feather: number };
  magicWand: {
    mode: MarqueeMode;
    tolerance: number;
    contiguous: boolean;
    antiAlias: boolean;
    expand: number;
    allLayers: boolean;
  };
  brush: BrushOptions;
  eyedropper: { sampleSize: SampleSize; sample: SampleSource };
  clone: { size: number; hardness: number; opacity: number; aligned: boolean };
  fill: {
    tolerance: number;
    contiguous: boolean;
    opacity: number;
    antiAlias: boolean;
    expand: number;
    allLayers: boolean;
  };
  text: TextToolOptions;
}

export interface TextToolOptions {
  effects: TextEffects;
  fontFamily: string;
  fontSize: number;
  align: TextSource['align'];
  leadingPx: number | null;
  tracking: number;
  scaleX: number;
  scaleY: number;
  fauxBold: boolean;
  fauxItalic: boolean;
  allCaps: boolean;
  underline: boolean;
  strikethrough: boolean;
}

export function defaultTextToolOptions(
  fontFamily: string,
  extras: Partial<TextToolOptions> = {},
): TextToolOptions {
  return {
    fontFamily,
    effects: { ...defaultEffects },
    fontSize: 24,
    align: 'left',
    leadingPx: null,
    tracking: 0,
    scaleX: 100,
    scaleY: 100,
    fauxBold: false,
    fauxItalic: false,
    allCaps: false,
    underline: false,
    strikethrough: false,
    ...extras,
  };
}

export function textSourceFromOptions(
  content: string,
  options: TextToolOptions,
  color: RGBA,
): TextSource {
  const { fontSize, effects, ...style } = options;
  return { ...style, content, fontSizePx: fontSize, color: { ...color }, effects: { ...effects } };
}

export interface ToolPointerEvent {
  doc: Point;
  screen: Point;
  pressure: number;
  pen?: boolean;
  buttons: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  coalesced: (Point & { pressure?: number })[];
}

export interface ToolContext {
  doc: Document;
  viewport: Viewport;
  options: ToolOptionsSnapshot;
  foreground: RGBA;
  spaceDown: boolean;
  altDown: boolean;
  shiftDown?: boolean;
  primaryDown?: boolean;
  precise?: boolean;
  hover: Point | null;
  requestRender(): void;
  requestOverlay(): void;
  panBy(dx: number, dy: number): void;
  commitSelection(
    next: Selection | null,
    kind: 'replace' | 'add' | 'subtract' | 'intersect' | 'move' | 'deselect',
  ): void;
  execute(cmd: Command): void;
  setWandTolerance?(value: number): void;
  setForeground(hex: string): void;
  setLivePaint(paint: LivePaint | null): void;
  composite(): Surface;
  sampleColor(docX: number, docY: number): RGBA | null;
  adjustingBrush?: boolean;
  setBrushPercent?(key: 'opacity' | 'flow', value: number): void;
  adjustBrush(sizeDelta: number, hardnessDelta: number): void;
  reportFloodFillError(): void;
  reportLayerSurfaceTooLarge(width: number, height: number): void;
  historyLabel(
    kind:
      | 'brush'
      | 'eraser'
      | 'clone'
      | 'moveLayer'
      | 'movePixels'
      | 'fill'
      | 'crop'
      | 'type'
      | 'editText'
      | 'freeTransform'
      | 'maskBrush',
  ): string;
  setToolSession(active: boolean): void;
  setTextEditor(session: TextEditorSession | null): void;
  loadTextStyle(source: TextSource): void;
  textLayerName(content: string): string;
  /** 非文字图层立即返回 true；否则弹出栅格化确认，确定后执行 then 并返回 false。 */
  ensureRasterized(then: () => void): boolean;
  selectLayer(layerId: LayerId): void;
}

export interface TextEditorSession {
  content: string;
  anchor: Point;
}

export interface SelectionPreview {
  selection: Selection | null;
  offset?: Point;
}

export interface Tool {
  selectionPreview?(): SelectionPreview | undefined;
  readonly id: ToolId;
  cursor(ctx: ToolContext): string;
  busy(): boolean;
  activate?(ctx: ToolContext): void;
  deactivate?(ctx: ToolContext): void;
  pointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  pointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  pointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  /** 浏览器中断指针时，工具可按最后收到的位置收束拖动。 */
  pointerCancel?(ctx: ToolContext): void;
  keyDown?(e: KeyboardEvent, ctx: ToolContext): boolean;
  drawOverlay?(g: CanvasRenderingContext2D, ctx: ToolContext): void;
  commitSession?(ctx: ToolContext): void;
  cancelSession?(ctx: ToolContext): void;
}

export class IdleTool implements Tool {
  constructor(readonly id: ToolId) {}
  cursor(_ctx: ToolContext): string {
    return 'default';
  }
  busy(): boolean {
    return false;
  }
}
