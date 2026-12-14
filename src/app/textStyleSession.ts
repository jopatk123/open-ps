import {
  ReplaceSurfaceCommand,
  snapshotSurface,
  type SurfaceSnapshot,
} from '../document/history/commands/ReplaceSurfaceCommand';
import { cloneTextSource, type Layer, type TextSource } from '../document/Layer';
import type { Document } from '../document/Document';
import { LayerSurfaceSizeError } from '../document/ops/canvasGeometry';
import { layerRect } from '../document/ops/floatPixels';
import { remappedMask } from '../document/ops/layerMask';
import {
  autoLeadingPx,
  renderText,
  resolveTextStyle,
  textEditAnchor,
  textSourcesEqual,
  textSurfaceOrigin,
} from '../document/ops/renderText';
import { unionRect, type Point } from '../lib/geometry';
import { hexToRgba } from '../lib/color';
import type { RGBA } from '../lib/color';
import type { DocumentId, LayerId } from '../lib/id';
import type { TextEditorSession, TextToolOptions } from '../tools/Tool';
import { defaultTextToolOptions } from '../tools/Tool';
import type { Viewport } from '../canvas/Viewport';

export { autoLeadingPx };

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

export function tryApplyTextSource(
  doc: Document,
  layer: Layer,
  source: TextSource,
  gesture: TextStyleGesture,
): { ok: true } | { ok: false; error: LayerSurfaceSizeError } {
  if (layer.text && textSourcesEqual(layer.text, source)) return { ok: true };
  const beforeRect = layerRect(layer);
  try {
    const { surface, layout } = renderText(source);
    const origin = textSurfaceOrigin(gesture.anchor, layout, source.align);
    const mask = remappedMask(gesture.before, {
      ...origin,
      width: surface.width,
      height: surface.height,
    });
    layer.surface = surface;
    layer.x = origin.x;
    layer.y = origin.y;
    if (mask) layer.mask = mask;
    else delete layer.mask;
    layer.text = cloneTextSource(source);
  } catch (error) {
    if (!(error instanceof LayerSurfaceSizeError)) throw error;
    return { ok: false, error };
  }
  const dirty = unionRect(beforeRect, layerRect(layer));
  doc.notifyPixels(layer.id, dirty);
  doc.notifyStructure();
  return { ok: true };
}

export function restoreTextSnapshot(doc: Document, layer: Layer, snap: SurfaceSnapshot): void {
  const beforeRect = layerRect(layer);
  layer.surface = snap.surface;
  layer.x = snap.x;
  layer.y = snap.y;
  if (snap.mask) layer.mask = new Uint8Array(snap.mask);
  else delete layer.mask;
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
    if (layer.surface !== gesture.before.surface) restoreTextSnapshot(doc, layer, gesture.before);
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
  source: TextSource;
  content: string;
  left: number;
  top: number;
  zoom: number;
  align: TextSource['align'];
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  lineInset: number;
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
  const lineHeight = leading / sy;
  const deco = [options.underline ? 'underline' : '', options.strikethrough ? 'line-through' : '']
    .filter(Boolean)
    .join(' ');
  return {
    source: textSourceFromOptions(session.content, options, hexToRgba(color)),
    content: session.content,
    left: screen.x,
    top: screen.y,
    zoom: viewport.zoom,
    align: options.align,
    fontFamily: options.fontFamily,
    fontSize: options.fontSize,
    lineHeight,
    lineInset: Math.max(0, (options.fontSize - lineHeight) / 2),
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
