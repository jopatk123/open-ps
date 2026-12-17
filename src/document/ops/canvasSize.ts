import type { RGBA } from '../../lib/color';
import { transformPath } from '../history/commands/workPathCommand';
import { intersectRect, unionRect, type Rect } from '../../lib/geometry';
import { validateDocumentSize } from '../createDocument';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { ResizeCanvasCommand } from '../history/commands/ResizeCanvasCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import type { Layer } from '../Layer';
import { AdjustmentSurface, createSurface, drawOnto, get2d } from '../surface';
import { assertLayerSurfaceSize, originShift, type Anchor } from './canvasGeometry';
import { remappedMask } from './layerMask';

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
  if (sameSize) return null;
  const canvas = { x: 0, y: 0, width: nextW, height: nextH };
  const oldCanvas = { x: ox, y: oy, width: doc.width, height: doc.height };
  const overlap = intersectRect(canvas, oldCanvas)!;
  const grows = overlap.width !== nextW || overlap.height !== nextH;
  const parts: Command[] = [];

  const bottom = doc.layers.find((l) => !l.adjustment);
  for (const layer of doc.layers) {
    const after = { ...snapshotLayerProps(layer), x: layer.x + ox, y: layer.y + oy };
    if (layer.adjustment && !layer.mask) {
      // 无蒙版的调整范围始终覆盖整张画布，首次落笔时按新尺寸生成蒙版。
      parts.push(
        new ReplaceSurfaceCommand({
          layerId: layer.id,
          before: snapshotSurface(layer),
          after: { surface: new AdjustmentSurface(nextW, nextH), x: 0, y: 0 },
          label: opts.label,
        }),
      );
    } else if (fill && grows && layer === bottom) {
      const grown = growLayerWithFill(layer, after.x, after.y, canvas, overlap, fill);
      parts.push(
        new ReplaceSurfaceCommand({
          layerId: layer.id,
          before: snapshotSurface(layer),
          after: {
            ...grown,
            mask: remappedMask(
              { ...layer, x: after.x, y: after.y },
              {
                x: grown.x,
                y: grown.y,
                width: grown.surface.width,
                height: grown.surface.height,
              },
            ),
          },
          label: opts.label,
        }),
      );
    } else if (ox !== 0 || oy !== 0) {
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

  if (doc.workPath)
    parts.push(transformPath(doc.workPath, ({ x, y }) => ({ x: x + ox, y: y + oy })));
  parts.push(
    new ResizeCanvasCommand({
      before: { width: doc.width, height: doc.height, selection: doc.selection },
      after: {
        width: nextW,
        height: nextH,
        selection: doc.selection?.reframe(nextW, nextH, ox, oy) ?? null,
      },
      label: opts.label,
    }),
  );
  return parts.length === 1 ? parts[0]! : new CompositeCommand(opts.label, parts);
}

function extendColor(extend: CanvasExtend, foreground: RGBA): RGBA | null {
  if (extend === 'transparent') return null;
  if (extend === 'white') return { r: 255, g: 255, b: 255, a: 255 };
  return { ...foreground, a: 255 };
}

function growLayerWithFill(
  layer: Layer,
  x: number,
  y: number,
  canvas: Rect,
  overlap: Rect,
  color: RGBA,
): { surface: ReturnType<typeof createSurface>; x: number; y: number } {
  const union = unionRect(canvas, {
    x,
    y,
    width: layer.surface.width,
    height: layer.surface.height,
  });
  assertLayerSurfaceSize(union.width, union.height);
  const surface = createSurface(union.width, union.height);
  const ctx = get2d(surface);
  ctx.fillStyle = `rgb(${color.r},${color.g},${color.b})`;
  const right = overlap.x + overlap.width;
  const bottom = overlap.y + overlap.height;
  ctx.fillRect(-union.x, -union.y, canvas.width, overlap.y);
  ctx.fillRect(-union.x, bottom - union.y, canvas.width, canvas.height - bottom);
  ctx.fillRect(-union.x, overlap.y - union.y, overlap.x, overlap.height);
  ctx.fillRect(right - union.x, overlap.y - union.y, canvas.width - right, overlap.height);
  drawOnto(surface, layer.surface, x - union.x, y - union.y);
  return { surface, x: union.x, y: union.y };
}
