import { rgbaToCss } from '../../lib/color';
import type { Point } from '../../lib/geometry';
import type { TextSource } from '../Layer';
import { createSurface, get2d, type Surface } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';

export const TEXT_PAD = 2;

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
  lines: TextLineLayout[];
}

export function textLineHeight(fontSize: number): number {
  return Math.max(1, Math.ceil(fontSize * 1.2));
}

export function layoutText(source: TextSource, measure: (line: string) => number): TextLayout {
  const lines = source.content.split('\n');
  const lineHeight = textLineHeight(source.fontSizePx);
  const height = lines.length * lineHeight + TEXT_PAD * 2;
  assertLayerSurfaceSize(1, height);
  const widths = lines.map((line) => measure(line));
  const inner = widths.reduce((max, width) => Math.max(max, width), 1);
  const width = Math.ceil(inner) + TEXT_PAD * 2;
  assertLayerSurfaceSize(width, height);
  return {
    width,
    height,
    lineHeight,
    lines: lines.map((text, i) => {
      const w = widths[i] ?? 0;
      let x = TEXT_PAD;
      if (source.align === 'center') x = TEXT_PAD + (inner - w) / 2;
      if (source.align === 'right') x = TEXT_PAD + inner - w;
      return { text, x, y: TEXT_PAD + i * lineHeight, width: w };
    }),
  };
}

/** 由对齐锚点（首行顶边）得到图层表面左上角。 */
export function textSurfaceOrigin(
  anchor: Point,
  layout: TextLayout,
  align: TextSource['align'],
): Point {
  const inner = layout.width - TEXT_PAD * 2;
  let x = Math.round(anchor.x) - TEXT_PAD;
  if (align === 'center') x = Math.round(anchor.x - inner / 2) - TEXT_PAD;
  if (align === 'right') x = Math.round(anchor.x - inner) - TEXT_PAD;
  return { x, y: Math.round(anchor.y) - TEXT_PAD };
}

export function applyTextFont(
  ctx: { font: string; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline },
  source: TextSource,
): void {
  ctx.font = `${source.fontSizePx}px ${source.fontFamily}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

export function renderText(source: TextSource): { surface: Surface; layout: TextLayout } {
  const probe = createSurface(1, 1);
  const measureCtx = get2d(probe);
  applyTextFont(measureCtx, source);
  const layout = layoutText(source, (line) => measureCtx.measureText(line).width);
  const surface = createSurface(layout.width, layout.height);
  const ctx = get2d(surface);
  applyTextFont(ctx, source);
  ctx.fillStyle = rgbaToCss(source.color);
  for (const line of layout.lines) {
    if (line.text.length === 0) continue;
    ctx.fillText(line.text, line.x, line.y);
  }
  return { surface, layout };
}
