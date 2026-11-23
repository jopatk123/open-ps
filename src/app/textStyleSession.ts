import {
  ReplaceSurfaceCommand,
  snapshotSurface,
  type SurfaceSnapshot,
} from '../document/history/commands/ReplaceSurfaceCommand';
import { cloneTextSource, type Layer, type TextSource } from '../document/Layer';
import type { Document } from '../document/Document';
import { LayerSurfaceSizeError } from '../document/ops/canvasGeometry';
import { layerRect } from '../document/ops/floatPixels';
import {
  autoLeadingPx,
  renderText,
  resolveTextStyle,
  textEditAnchor,
  textSourcesEqual,
  textSurfaceOrigin,
} from '../document/ops/renderText';
import { unionRect, type Point } from '../lib/geometry';
import type { RGBA } from '../lib/color';
import type { DocumentId, LayerId } from '../lib/id';
import type { TextEditorSession, TextToolOptions } from '../tools/Tool';
import { defaultTextToolOptions } from '../tools/Tool';
import type { Viewport } from '../canvas/Viewport';

export { autoLeadingPx, resolveTextStyle };

export function textToolOptionsFromSource(source: TextSource): TextToolOptions {
  const style = resolveTextStyle(source);
  return {
    fontFamily: style.fontFamily,
    fontSize: style.fontSizePx,
    align: style.align,
    leadingPx: style.leadingPx,
    tracking: style.tracking,
    scaleX: style.scaleX,
    scaleY: style.scaleY,
    fauxBold: style.fauxBold,
    fauxItalic: style.fauxItalic,
    allCaps: style.allCaps,
    underline: style.underline,
    strikethrough: style.strikethrough,
  };
}

export function textSourceFromOptions(
  content: string,
  options: TextToolOptions,
  color: RGBA,
): TextSource {
  return {
    content,
    fontFamily: options.fontFamily,
    fontSizePx: options.fontSize,
    align: options.align,
    color: { ...color },
    leadingPx: options.leadingPx,
    tracking: options.tracking,
    scaleX: options.scaleX,
    scaleY: options.scaleY,
    fauxBold: options.fauxBold,
    fauxItalic: options.fauxItalic,
    allCaps: options.allCaps,
    underline: options.underline,
    strikethrough: options.strikethrough,
  };
}

export function resetTypography(options: TextToolOptions): TextToolOptions {
  return defaultTextToolOptions(options.fontFamily, { align: options.align });
}

export interface TextStyleGesture {
  documentId: DocumentId;
  layerId: LayerId;
  before: SurfaceSnapshot;
  anchor: Point;
  raf: number;
  pending: TextSource | null;
}

export function applyTextSourceToLayer(layer: Layer, source: TextSource, anchor: Point): void {
  const { surface, layout } = renderText(source);
  const origin = textSurfaceOrigin(anchor, layout, source.align);
  layer.surface = surface;
  layer.x = origin.x;
  layer.y = origin.y;
  layer.text = cloneTextSource(source);
}

export function tryApplyTextSource(
  doc: Document,
  layer: Layer,
  source: TextSource,
  anchor: Point,
): { ok: true; dirty: ReturnType<typeof layerRect> } | { ok: false; error: LayerSurfaceSizeError } {
  const beforeRect = layerRect(layer);
  try {
    applyTextSourceToLayer(layer, source, anchor);
  } catch (error) {
    if (!(error instanceof LayerSurfaceSizeError)) throw error;
    return { ok: false, error };
  }
  const dirty = unionRect(beforeRect, layerRect(layer));
  doc.notifyPixels(layer.id, dirty);
  doc.notifyStructure();
  return { ok: true, dirty };
}

export function restoreTextSnapshot(doc: Document, layer: Layer, snap: SurfaceSnapshot): void {
  const beforeRect = layerRect(layer);
  layer.surface = snap.surface;
  layer.x = snap.x;
  layer.y = snap.y;
  if (snap.text) layer.text = cloneTextSource(snap.text);
  else delete layer.text;
  doc.notifyPixels(layer.id, unionRect(beforeRect, layerRect(layer)));
  doc.notifyStructure();
}

export function beginTextStyleGesture(doc: Document, layer: Layer): TextStyleGesture | null {
  if (!layer.text) return null;
  return {
    documentId: doc.id,
    layerId: layer.id,
    before: snapshotSurface(layer),
    anchor: textEditAnchor(layer),
    raf: 0,
    pending: null,
  };
}

export function commitTextStyleHistory(
  doc: Document,
  layer: Layer,
  gesture: TextStyleGesture,
  label: string,
): void {
  const beforeText = gesture.before.text;
  if (layer.text && beforeText && textSourcesEqual(layer.text, beforeText)) {
    restoreTextSnapshot(doc, layer, gesture.before);
    return;
  }
  doc.commit(
    new ReplaceSurfaceCommand({
      layerId: layer.id,
      before: gesture.before,
      after: snapshotSurface(layer),
      label,
    }),
  );
}

export interface TextEditorCss {
  content: string;
  left: number;
  top: number;
  zoom: number;
  align: TextSource['align'];
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  fontWeight: string;
  fontStyle: string;
  textTransform: string;
  textDecoration: string;
  scaleX: number;
  scaleY: number;
  color: string;
}

export function buildTextEditorCss(
  session: TextEditorSession,
  viewport: Viewport,
  options: TextToolOptions,
  color: string,
): TextEditorCss {
  const screen = viewport.toScreen(session.anchor);
  const sy = options.scaleY / 100;
  const leading = options.leadingPx ?? autoLeadingPx(options.fontSize, options.scaleY);
  const deco = [options.underline ? 'underline' : '', options.strikethrough ? 'line-through' : '']
    .filter(Boolean)
    .join(' ');
  return {
    content: session.content,
    left: screen.x,
    top: screen.y,
    zoom: viewport.zoom,
    align: options.align,
    fontFamily: options.fontFamily,
    fontSize: options.fontSize,
    lineHeight: leading / sy,
    letterSpacing: (options.tracking / 1000) * options.fontSize,
    fontWeight: options.fauxBold ? '700' : '400',
    fontStyle: options.fauxItalic ? 'italic' : 'normal',
    textTransform: options.allCaps ? 'uppercase' : 'none',
    textDecoration: deco || 'none',
    scaleX: options.scaleX / 100,
    scaleY: sy,
    color,
  };
}

export function revertFailedTextStyle(
  doc: Document,
  layer: Layer,
  gesture: TextStyleGesture,
  pending: TextSource,
): TextToolOptions | undefined {
  restoreTextSnapshot(doc, layer, gesture.before);
  const source = gesture.before.text ?? pending;
  return gesture.before.text ? textToolOptionsFromSource(source) : undefined;
}

export function commitOpenTextStyleGesture(
  gesture: TextStyleGesture,
  documents: Map<DocumentId, Document>,
  label: string,
): { gesture: null; toast?: { width: number; height: number } } {
  if (gesture.raf) {
    cancelAnimationFrame(gesture.raf);
    gesture.raf = 0;
  }
  const doc = documents.get(gesture.documentId);
  const layer = doc?.layerById(gesture.layerId);
  if (gesture.pending && doc && layer) {
    const result = tryApplyTextSource(doc, layer, gesture.pending, gesture.anchor);
    gesture.pending = null;
    if (!result.ok) {
      restoreTextSnapshot(doc, layer, gesture.before);
      return { gesture: null, toast: { width: result.error.width, height: result.error.height } };
    }
  }
  if (doc && layer) commitTextStyleHistory(doc, layer, gesture, label);
  return { gesture: null };
}
