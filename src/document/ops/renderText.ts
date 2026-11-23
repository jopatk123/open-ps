import { rgbaToCss } from '../../lib/color';
import { clamp, type Point } from '../../lib/geometry';
import type { TextSource } from '../Layer';
import { createSurface, get2d, type Surface, type Surface2D } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';

export interface ResolvedTextStyle {
  fontFamily: string;
  fontSizePx: number;
  color: TextSource['color'];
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

export interface TextLineLayout {
  text: string;
  x: number;
  y: number;
  width: number;
  glyphs: { text: string; x: number }[] | null;
}

export interface TextLayout {
  width: number;
  height: number;
  lineHeight: number;
  padX: number;
  padY: number;
  lines: TextLineLayout[];
}

export function autoLeadingPx(fontSizePx: number, scaleY = 100): number {
  return Math.max(1, Math.ceil(fontSizePx * (scaleY / 100) * 1.2));
}

export function textSourcesEqual(a: TextSource, b: TextSource): boolean {
  const left = resolveTextStyle(a);
  const right = resolveTextStyle(b);
  return (
    a.content === b.content &&
    left.fontFamily === right.fontFamily &&
    left.fontSizePx === right.fontSizePx &&
    left.align === right.align &&
    left.leadingPx === right.leadingPx &&
    left.tracking === right.tracking &&
    left.scaleX === right.scaleX &&
    left.scaleY === right.scaleY &&
    left.fauxBold === right.fauxBold &&
    left.fauxItalic === right.fauxItalic &&
    left.allCaps === right.allCaps &&
    left.underline === right.underline &&
    left.strikethrough === right.strikethrough &&
    left.color.r === right.color.r &&
    left.color.g === right.color.g &&
    left.color.b === right.color.b &&
    left.color.a === right.color.a
  );
}

export function resolveTextStyle(source: TextSource): ResolvedTextStyle {
  return {
    fontFamily: source.fontFamily,
    fontSizePx: clamp(Math.round(source.fontSizePx), 1, 1000),
    color: source.color,
    align: source.align,
    leadingPx: source.leadingPx == null ? null : clamp(Math.round(source.leadingPx), 1, 2000),
    tracking: clamp(Math.round(source.tracking ?? 0), -1000, 1000),
    scaleX: clamp(Math.round(source.scaleX ?? 100), 10, 1000),
    scaleY: clamp(Math.round(source.scaleY ?? 100), 10, 1000),
    fauxBold: !!source.fauxBold,
    fauxItalic: !!source.fauxItalic,
    allCaps: !!source.allCaps,
    underline: !!source.underline,
    strikethrough: !!source.strikethrough,
  };
}

export function computeTextPadding(style: ResolvedTextStyle): { padX: number; padY: number } {
  const sx = style.scaleX / 100;
  const sy = style.scaleY / 100;
  const padX = Math.max(2, Math.ceil(style.fontSizePx * sx * (style.fauxItalic ? 0.25 : 0.08)));
  const extraY = style.underline || style.strikethrough || sy > 1 || style.fauxBold ? 0.15 : 0.08;
  const padY = Math.max(2, Math.ceil(style.fontSizePx * sy * extraY));
  return { padX, padY };
}

export function effectiveLeading(style: ResolvedTextStyle): number {
  return style.leadingPx ?? autoLeadingPx(style.fontSizePx, style.scaleY);
}

export function displayTextContent(content: string, allCaps: boolean): string {
  return allCaps ? content.toLocaleUpperCase() : content;
}

export function canvasFont(style: ResolvedTextStyle): string {
  const italic = style.fauxItalic ? 'italic ' : '';
  const weight = style.fauxBold ? '700 ' : '400 ';
  return `${italic}${weight}${style.fontSizePx}px ${style.fontFamily}`;
}

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(
      (part) => part.segment,
    );
  }
  return Array.from(text);
}

function measureDisplayLine(
  line: string,
  style: ResolvedTextStyle,
  measure: (text: string) => number,
): Pick<TextLineLayout, 'text' | 'width' | 'glyphs'> {
  const sx = style.scaleX / 100;
  if (style.tracking === 0 || !line) {
    return { text: line, width: line ? measure(line) * sx : 0, glyphs: null };
  }
  const trackingPx = (style.tracking / 1000) * style.fontSizePx;
  let x = 0;
  let left = 0;
  let right = 0;
  const glyphs = splitGraphemes(line).map((text) => {
    const glyph = { text, x };
    const end = x + measure(text);
    left = Math.min(left, x);
    right = Math.max(right, end);
    x = end + trackingPx;
    return glyph;
  });
  for (const glyph of glyphs) glyph.x -= left;
  return { text: line, width: (right - left) * sx, glyphs };
}

function decorationThickness(size: number): number {
  return Math.max(1, Math.round(size * 0.06));
}

export function layoutText(source: TextSource, measure: (line: string) => number): TextLayout {
  const style = resolveTextStyle(source);
  const content = displayTextContent(source.content, style.allCaps);
  const lines = content.split('\n');
  const lineHeight = effectiveLeading(style);
  const { padX, padY } = computeTextPadding(style);
  const size = style.fontSizePx * (style.scaleY / 100);
  const lastLineHeight = Math.max(
    lineHeight,
    size,
    style.underline ? size * 0.92 + decorationThickness(size) : 0,
  );
  const height = Math.ceil((lines.length - 1) * lineHeight + lastLineHeight) + padY * 2;
  assertLayerSurfaceSize(1, height);
  const measured = lines.map((line) => measureDisplayLine(line, style, measure));
  const inner = Math.ceil(measured.reduce((max, line) => Math.max(max, line.width), 1));
  const width = inner + padX * 2;
  assertLayerSurfaceSize(width, height);
  return {
    width,
    height,
    lineHeight,
    padX,
    padY,
    lines: measured.map((line, i) => {
      let x = padX;
      if (style.align === 'center') x += Math.floor(inner / 2) - line.width / 2;
      if (style.align === 'right') x += inner - line.width;
      return { ...line, x, y: padY + i * lineHeight };
    }),
  };
}

/** 由对齐锚点（首行顶边）得到图层表面左上角。 */
export function textSurfaceOrigin(
  anchor: Point,
  layout: TextLayout,
  align: TextSource['align'],
): Point {
  const inner = layout.width - layout.padX * 2;
  let x = Math.round(anchor.x) - layout.padX;
  if (align === 'center') x -= Math.floor(inner / 2);
  if (align === 'right') x = Math.round(anchor.x - inner) - layout.padX;
  return { x, y: Math.round(anchor.y) - layout.padY };
}

export function textEditAnchor(layer: {
  x: number;
  y: number;
  surface: { width: number };
  text?: TextSource;
}): Point {
  if (!layer.text) return { x: layer.x, y: layer.y };
  const style = resolveTextStyle(layer.text);
  const { padX, padY } = computeTextPadding(style);
  const inner = Math.max(1, layer.surface.width - padX * 2);
  const y = layer.y + padY;
  if (style.align === 'center') return { x: layer.x + padX + Math.floor(inner / 2), y };
  if (style.align === 'right') return { x: layer.x + padX + inner, y };
  return { x: layer.x + padX, y };
}

export function applyTextFont(
  ctx: { font: string; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline },
  source: TextSource,
): void {
  const style = resolveTextStyle(source);
  ctx.font = canvasFont(style);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

function drawLineText(ctx: Surface2D, line: TextLineLayout, style: ResolvedTextStyle): void {
  const sx = style.scaleX / 100;
  const sy = style.scaleY / 100;
  ctx.save();
  ctx.translate(line.x, line.y);
  ctx.scale(sx, sy);
  if (line.glyphs) {
    for (const glyph of line.glyphs) ctx.fillText(glyph.text, glyph.x, 0);
  } else {
    ctx.fillText(line.text, 0, 0);
  }
  ctx.restore();
}

function drawDecorations(ctx: Surface2D, line: TextLineLayout, style: ResolvedTextStyle): void {
  if (!line.text || (!style.underline && !style.strikethrough)) return;
  const sy = style.scaleY / 100;
  const size = style.fontSizePx * sy;
  const thickness = decorationThickness(size);
  const width = Math.max(1, line.width);
  if (style.underline) ctx.fillRect(line.x, line.y + size * 0.92, width, thickness);
  if (style.strikethrough) ctx.fillRect(line.x, line.y + size * 0.48, width, thickness);
}

export function renderText(source: TextSource): { surface: Surface; layout: TextLayout } {
  const style = resolveTextStyle(source);
  const probe = createSurface(1, 1);
  const measureCtx = get2d(probe);
  applyTextFont(measureCtx, source);
  const measure = (text: string) => measureCtx.measureText(text).width;
  const layout = layoutText(source, measure);
  const surface = createSurface(layout.width, layout.height);
  const ctx = get2d(surface);
  applyTextFont(ctx, source);
  ctx.fillStyle = rgbaToCss(source.color);
  for (const line of layout.lines) {
    if (line.text.length === 0) continue;
    drawLineText(ctx, line, style);
    drawDecorations(ctx, line, style);
  }
  return { surface, layout };
}
