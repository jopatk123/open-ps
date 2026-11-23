import { rgbaToCss } from '../../lib/color';
import { clamp, type Point } from '../../lib/geometry';
import type { TextSource } from '../Layer';
import { createSurface, get2d, type Surface, type Surface2D } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';

export const TEXT_PAD = 2;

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

export function textLineHeight(fontSize: number): number {
  return autoLeadingPx(fontSize, 100);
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
): number {
  if (!line) return 0;
  const trackingPx = (style.tracking / 1000) * style.fontSizePx;
  if (style.tracking === 0) return measure(line);
  const glyphs = splitGraphemes(line);
  let width = 0;
  for (let i = 0; i < glyphs.length; i++) {
    width += measure(glyphs[i] ?? '');
    if (i < glyphs.length - 1) width += trackingPx;
  }
  return width;
}

export function layoutText(source: TextSource, measure: (line: string) => number): TextLayout {
  const style = resolveTextStyle(source);
  const content = displayTextContent(source.content, style.allCaps);
  const lines = content.split('\n');
  const sx = style.scaleX / 100;
  const lineHeight = effectiveLeading(style);
  const { padX, padY } = computeTextPadding(style);
  const height = lines.length * lineHeight + padY * 2;
  assertLayerSurfaceSize(1, height);
  const widths = lines.map((line) => measureDisplayLine(line, style, measure) * sx);
  const inner = widths.reduce((max, width) => Math.max(max, width), 1);
  const width = Math.ceil(inner) + padX * 2;
  assertLayerSurfaceSize(width, height);
  return {
    width,
    height,
    lineHeight,
    padX,
    padY,
    lines: lines.map((text, i) => {
      const w = widths[i] ?? 0;
      let x = padX;
      if (style.align === 'center') x = padX + (inner - w) / 2;
      if (style.align === 'right') x = padX + inner - w;
      return { text, x, y: padY + i * lineHeight, width: w };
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
  if (align === 'center') x = Math.round(anchor.x - inner / 2) - layout.padX;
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
  if (style.align === 'center') return { x: layer.x + padX + inner / 2, y };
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

function drawLineText(
  ctx: Surface2D,
  line: TextLineLayout,
  style: ResolvedTextStyle,
  measure: (text: string) => number,
): void {
  const sx = style.scaleX / 100;
  const sy = style.scaleY / 100;
  const trackingPx = (style.tracking / 1000) * style.fontSizePx;
  ctx.save();
  ctx.translate(line.x, line.y);
  ctx.scale(sx, sy);
  if (style.tracking === 0 || !line.text) {
    if (line.text) ctx.fillText(line.text, 0, 0);
  } else {
    let x = 0;
    const glyphs = splitGraphemes(line.text);
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i] ?? '';
      ctx.fillText(g, x, 0);
      x += measure(g) + (i < glyphs.length - 1 ? trackingPx : 0);
    }
  }
  ctx.restore();
}

function drawDecorations(ctx: Surface2D, line: TextLineLayout, style: ResolvedTextStyle): void {
  if (!line.text || (!style.underline && !style.strikethrough)) return;
  const sy = style.scaleY / 100;
  const size = style.fontSizePx * sy;
  const thickness = Math.max(1, Math.round(size * 0.06));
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
    drawLineText(ctx, line, style, measure);
    drawDecorations(ctx, line, style);
  }
  return { surface, layout };
}
