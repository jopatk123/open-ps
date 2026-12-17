import { transformPath } from '../history/commands/workPathCommand';
import { isValidResolution, normalizeResolution } from '../../lib/units';
import { validateDocumentSize } from '../createDocument';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { ResizeCanvasCommand } from '../history/commands/ResizeCanvasCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { AdjustmentSurface, createSurface, readPixels, writePixels } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';
import { resamplePixels, type ResampleMethod } from './resample';
import { resampledMask } from './layerMask';

export interface ImageSizeOpts {
  width: number;
  height: number;
  method: ResampleMethod;
  /** 像素/英寸；缺省保留原分辨率。 */
  resolution?: number;
  label: string;
}

export function imageSizeCommand(doc: Document, opts: ImageSizeOpts): Command | null {
  const nextW = Math.round(opts.width);
  const nextH = Math.round(opts.height);
  if (validateDocumentSize(nextW, nextH)) return null;
  const nextRes =
    opts.resolution !== undefined && isValidResolution(opts.resolution)
      ? normalizeResolution(opts.resolution)
      : doc.resolution;
  const before = {
    width: doc.width,
    height: doc.height,
    selection: doc.selection,
    resolution: doc.resolution,
  };
  if (nextW === doc.width && nextH === doc.height) {
    if (nextRes === doc.resolution) return null;
    return new ResizeCanvasCommand({
      before,
      after: { ...before, resolution: nextRes },
      label: opts.label,
    });
  }
  const sx = nextW / doc.width;
  const sy = nextH / doc.height;
  const sizes = doc.layers.map((layer) => {
    const x = Math.round(layer.x * sx);
    const y = Math.round(layer.y * sy);
    const width = Math.max(1, Math.round((layer.x + layer.surface.width) * sx) - x);
    const height = Math.max(1, Math.round((layer.y + layer.surface.height) * sy) - y);
    assertLayerSurfaceSize(width, height);
    return { layer, x, y, width, height };
  });
  const parts: Command[] = [];
  for (const { layer, x, y, width, height } of sizes) {
    const surface = layer.adjustment
      ? new AdjustmentSurface(width, height)
      : createSurface(width, height);
    if (!layer.adjustment) {
      const src = readPixels(layer.surface, {
        x: 0,
        y: 0,
        width: layer.surface.width,
        height: layer.surface.height,
      });
      const scaled = resamplePixels(src, width, height, opts.method);
      writePixels(surface, scaled, 0, 0);
    }
    parts.push(
      new ReplaceSurfaceCommand({
        layerId: layer.id,
        before: snapshotSurface(layer),
        after: { surface, x, y, mask: resampledMask(layer, width, height, opts.method) },
        label: opts.label,
      }),
    );
  }
  const nextSel = doc.selection ? doc.selection.scale(nextW, nextH) : null;
  if (doc.workPath)
    parts.push(transformPath(doc.workPath, ({ x, y }) => ({ x: x * sx, y: y * sy })));
  parts.push(
    new ResizeCanvasCommand({
      before,
      after: {
        width: nextW,
        height: nextH,
        selection: nextSel && !nextSel.isEmpty() ? nextSel : null,
        resolution: nextRes,
      },
      label: opts.label,
    }),
  );
  return new CompositeCommand(opts.label, parts);
}
