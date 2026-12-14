import { resolveEffects, shadowOffset, type TextEffects } from '../textEffects';
import { rgbaToCss, hexToRgba } from '../../lib/color';
import { clamp, type Point } from '../../lib/geometry';
import type { TextSource } from '../Layer';
import { createSurface, get2d, type Surface, type Surface2D } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';

export interface ResolvedTextStyle {
  effects: TextEffects;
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
    (Object.keys(left.effects) as (keyof TextEffects)[]).every(
      (key) => left.effects[key] === right.effects[key],
    ) &&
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
    effects: resolveEffects(source.effects),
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
  const e = style.effects;
  const offset = shadowOffset(e);
  const extra = (scale: number, distance: number) =>
    Math.ceil(
      Math.max(
        e.background ? e.padding : 0,
        (e.stroke ? e.strokeWidth * scale : 0) +
          (e.shadow ? Math.abs(distance) + e.shadowBlur * 2 : 0),
      ),
    );
  return { padX: padX + extra(sx, offset.x), padY: padY + extra(sy, offset.y) };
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

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

function splitGraphemes(text: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(text), (part) => part.segment);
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

function drawLineText(
  ctx: Surface2D,
  line: TextLineLayout,
  style: ResolvedTextStyle,
  stroke = false,
): void {
  const sx = style.scaleX / 100;
  const sy = style.scaleY / 100;
  ctx.save();
  ctx.translate(line.x, line.y);
  ctx.scale(sx, sy);
  const draw = (text: string, x: number) => {
    if (stroke && 'strokeText' in ctx) ctx.strokeText(text, x, 0);
    else ctx.fillText(text, x, 0);
  };
  if (line.glyphs) {
    for (const glyph of line.glyphs) draw(glyph.text, glyph.x);
  } else draw(line.text, 0);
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

export function measureTextLayout(source: TextSource): TextLayout {
  const ctx = get2d(createSurface(1, 1));
  applyTextFont(ctx, source);
  const widths = new Map<string, number>();
  return layoutText(source, (text) => {
    let width = widths.get(text);
    if (width === undefined) {
      width = ctx.measureText(text).width;
      widths.set(text, width);
    }
    return width;
  });
}

// textarea 使用 UTF-16 偏移。按原文字素分界，避免光标落进 emoji 或组合字符中。
export function textCaretAt(source: TextSource, layout: TextLayout, point: Point): number {
  const index = clamp(
    Math.floor((point.y - layout.padY) / layout.lineHeight),
    0,
    layout.lines.length - 1,
  );
  const line = layout.lines[index]!;
  const lines = source.content.split('\n');
  const start = lines.slice(0, index).reduce((sum, v) => sum + v.length + 1, 0);
  const ctx = get2d(createSurface(1, 1));
  applyTextFont(ctx, source);
  const style = resolveTextStyle(source);
  const x = ((point.x - line.x) * 100) / style.scaleX;
  const raw = lines[index]!;
  const offsets = [0];
  for (const part of splitGraphemes(raw)) offsets.push(offsets[offsets.length - 1]! + part.length);
  if (line.glyphs) {
    let best = 0,
      distance = Infinity,
      glyphIndex = 0;
    for (let i = 0; i < offsets.length; i++) {
      const pos = line.glyphs[glyphIndex]?.x ?? (line.width * 100) / style.scaleX;
      if (Math.abs(pos - x) < distance) {
        best = offsets[i]!;
        distance = Math.abs(pos - x);
      }
      glyphIndex += splitGraphemes(
        displayTextContent(raw.slice(offsets[i], offsets[i + 1]), style.allCaps),
      ).length;
    }
    return start + best;
  }
  const width = (i: number) =>
    ctx.measureText(displayTextContent(raw.slice(0, offsets[i]), style.allCaps)).width;
  let lo = 0,
    hi = offsets.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (x < (width(mid) + width(mid + 1)) / 2) hi = mid;
    else lo = mid + 1;
  }
  return start + offsets[lo]!;
}

export function renderText(source: TextSource): { surface: Surface; layout: TextLayout } {
  const layout = measureTextLayout(source);
  const surface = createSurface(layout.width, layout.height);
  paintText(surface, source, layout);
  return { surface, layout };
}

export function paintText(surface: Surface, source: TextSource, layout: TextLayout) {
  const style = resolveTextStyle(source);
  const ctx = get2d(surface);
  const e = style.effects;
  const tint = (hex: string, opacity: number) =>
    rgbaToCss(hexToRgba(hex, Math.round((255 * opacity) / 100)));
  if (e.background && source.content) {
    const x = layout.padX - e.padding,
      y = layout.padY - e.padding;
    const w = layout.width - x * 2,
      h = layout.height - y * 2;
    ctx.fillStyle = tint(e.backgroundColor, e.backgroundOpacity);
    if ('roundRect' in ctx && e.radius) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, e.radius);
      ctx.fill();
    } else ctx.fillRect(x, y, w, h);
  }
  // 先画完整的字形层，再投影一次，避免描边和相邻字形重复叠加阴影。
  const shadow = e.shadow && e.shadowOpacity > 0 && 'shadowColor' in ctx;
  const ink = shadow ? createSurface(layout.width, layout.height) : surface;
  const pen = ink === surface ? ctx : get2d(ink);
  applyTextFont(pen, source);
  if (e.stroke && 'strokeText' in pen) {
    pen.strokeStyle = e.strokeColor;
    pen.lineJoin = 'round';
    pen.lineWidth = 2 * e.strokeWidth;
    for (const line of layout.lines) if (line.text) drawLineText(pen, line, style, true);
  }
  pen.fillStyle = rgbaToCss(source.color);
  for (const line of layout.lines) {
    if (!line.text) continue;
    drawLineText(pen, line, style);
    drawDecorations(pen, line, style);
  }
  if (shadow && 'shadowColor' in ctx) {
    const offset = shadowOffset(e);
    ctx.save();
    ctx.shadowColor = tint(e.shadowColor, e.shadowOpacity);
    ctx.shadowBlur = e.shadowBlur;
    ctx.shadowOffsetX = offset.x;
    ctx.shadowOffsetY = offset.y;
    ctx.drawImage(ink as CanvasImageSource, 0, 0);
    ctx.restore();
  }
}
