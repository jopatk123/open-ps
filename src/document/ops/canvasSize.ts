import type { RGBA } from '../../lib/color';
import { unionRect, type Rect } from '../../lib/geometry';
import { validateDocumentSize } from '../createDocument';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { ResizeCanvasCommand } from '../history/commands/ResizeCanvasCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import type { Layer } from '../Layer';
import { createSurface, drawOnto, readPixels, writePixels } from '../surface';
import { originShift, type Anchor } from './canvasGeometry';

export type CanvasExtend = 'transparent' | 'white' | 'foreground';

export interface CanvasSizeOpts {
  width: number;
  height: number;
  relative: boolean;
  anchorX: Anchor;
  anchorY: Anchor;
  extend: CanvasExtend;
  foreground: RGBA;
  label: string;
}

export function canvasSizeCommand(doc: Document, opts: CanvasSizeOpts): Command | null {
  const nextW = Math.round(opts.relative ? doc.width + opts.width : opts.width);
  const nextH = Math.round(opts.relative ? doc.height + opts.height : opts.height);
  if (validateDocumentSize(nextW, nextH)) return null;
  const ox = originShift(doc.width, nextW, opts.anchorX);
  const oy = originShift(doc.height, nextH, opts.anchorY);
  const fill = extendColor(opts.extend, opts.foreground);
  const sameSize = nextW === doc.width && nextH === doc.height;
  const parts: Command[] = [];

  for (const layer of doc.layers) {
    const after = { ...snapshotLayerProps(layer), x: layer.x + ox, y: layer.y + oy };
    const isBottom = layer === doc.layers[0];
    if (fill && isBottom && (!sameSize || needsFill(doc, ox, oy, nextW, nextH))) {
      const grown = growLayerWithFill(layer, doc, ox, oy, nextW, nextH, fill);
      if (grown) {
        parts.push(
          new ReplaceSurfaceCommand({
            layerId: layer.id,
            before: snapshotSurface(layer),
            after: { surface: grown.surface, x: grown.x, y: grown.y, text: layer.text },
            label: opts.label,
          }),
        );
        continue;
      }
    }
    if (after.x !== layer.x || after.y !== layer.y) {
      parts.push(
        new SetLayerPropsCommand({
          layerId: layer.id,
          before: snapshotLayerProps(layer),
          after,
          label: opts.label,
        }),
      );
    }
  }

  if (sameSize && parts.length === 0) return null;

  const nextSel = doc.selection ? doc.selection.reframe(nextW, nextH, ox, oy) : null;
  if (!sameSize || (nextSel && !nextSel.equals(doc.selection))) {
    parts.push(
      new ResizeCanvasCommand({
        before: { width: doc.width, height: doc.height, selection: doc.selection },
        after: {
          width: nextW,
          height: nextH,
          selection: nextSel && !nextSel.isEmpty() ? nextSel : null,
        },
        label: opts.label,
      }),
    );
  }
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : new CompositeCommand(opts.label, parts);
}

function extendColor(extend: CanvasExtend, foreground: RGBA): RGBA | null {
  if (extend === 'transparent') return null;
  if (extend === 'white') return { r: 255, g: 255, b: 255, a: 255 };
  return { ...foreground, a: 255 };
}

function needsFill(doc: Document, ox: number, oy: number, newW: number, newH: number): boolean {
  const old: Rect = { x: ox, y: oy, width: doc.width, height: doc.height };
  const neu: Rect = { x: 0, y: 0, width: newW, height: newH };
  return !rectsEqual(old, neu) && !containsRect(old, neu);
}

function growLayerWithFill(
  layer: Layer,
  doc: Document,
  ox: number,
  oy: number,
  newW: number,
  newH: number,
  color: RGBA,
): { surface: ReturnType<typeof createSurface>; x: number; y: number } | null {
  const shifted: Rect = {
    x: layer.x + ox,
    y: layer.y + oy,
    width: layer.surface.width,
    height: layer.surface.height,
  };
  const canvas: Rect = { x: 0, y: 0, width: newW, height: newH };
  const union = unionRect(shifted, canvas);
  const surface = createSurface(union.width, union.height);
  drawOnto(surface, layer.surface, shifted.x - union.x, shifted.y - union.y);
  const oldCanvas: Rect = { x: ox, y: oy, width: doc.width, height: doc.height };
  const strip = expandStrip(canvas, oldCanvas);
  if (!strip) {
    if (
      shifted.x === union.x &&
      shifted.y === union.y &&
      shifted.width === union.width &&
      shifted.height === union.height
    ) {
      return null;
    }
    return { surface, x: union.x, y: union.y };
  }
  const pixels = readPixels(surface, {
    x: 0,
    y: 0,
    width: union.width,
    height: union.height,
  });
  let painted = false;
  for (let y = 0; y < union.height; y++) {
    const docY = union.y + y;
    for (let x = 0; x < union.width; x++) {
      const docX = union.x + x;
      if (docX < 0 || docY < 0 || docX >= newW || docY >= newH) continue;
      if (inRect(docX, docY, oldCanvas)) continue;
      const i = (y * union.width + x) * 4;
      pixels.data[i] = color.r;
      pixels.data[i + 1] = color.g;
      pixels.data[i + 2] = color.b;
      pixels.data[i + 3] = color.a;
      painted = true;
    }
  }
  if (painted) writePixels(surface, pixels, 0, 0);
  return { surface, x: union.x, y: union.y };
}

function expandStrip(canvas: Rect, oldCanvas: Rect): Rect | null {
  if (containsRect(oldCanvas, canvas)) return null;
  return canvas;
}

function inRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;
}

function containsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function rectsEqual(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
