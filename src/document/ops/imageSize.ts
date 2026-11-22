import { validateDocumentSize } from '../createDocument';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { ResizeCanvasCommand } from '../history/commands/ResizeCanvasCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { createSurface, readPixels, writePixels } from '../surface';
import { resamplePixels, type ResampleMethod } from './resample';

export interface ImageSizeOpts {
  width: number;
  height: number;
  method: ResampleMethod;
  label: string;
}

export function imageSizeCommand(doc: Document, opts: ImageSizeOpts): Command | null {
  const nextW = Math.round(opts.width);
  const nextH = Math.round(opts.height);
  if (validateDocumentSize(nextW, nextH)) return null;
  if (nextW === doc.width && nextH === doc.height) return null;
  const sx = nextW / doc.width;
  const sy = nextH / doc.height;
  const parts: Command[] = [];
  for (const layer of doc.layers) {
    const tw = Math.max(1, Math.round(layer.surface.width * sx));
    const th = Math.max(1, Math.round(layer.surface.height * sy));
    const nx = Math.round(layer.x * sx);
    const ny = Math.round(layer.y * sy);
    const src = readPixels(layer.surface, {
      x: 0,
      y: 0,
      width: layer.surface.width,
      height: layer.surface.height,
    });
    const scaled = resamplePixels(src, tw, th, opts.method);
    const surface = createSurface(tw, th);
    writePixels(surface, scaled, 0, 0);
    const text = layer.text
      ? { ...layer.text, fontSizePx: Math.max(1, Math.round(layer.text.fontSizePx * sy)) }
      : undefined;
    parts.push(
      new ReplaceSurfaceCommand({
        layerId: layer.id,
        before: snapshotSurface(layer),
        after: { surface, x: nx, y: ny, text },
        label: opts.label,
      }),
    );
  }
  const nextSel = doc.selection ? doc.selection.scale(nextW, nextH) : null;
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
  return new CompositeCommand(opts.label, parts);
}
