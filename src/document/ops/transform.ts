import { aabbOf, integerTranslation, type TransformBox } from '../../lib/affine';
import { intersectRect, unionRect, type Rect } from '../../lib/geometry';
import { CompositeCommand, type Command } from '../history/Command';
import { PixelPatchCommand } from '../history/commands/PixelPatchCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import { SetSelectionCommand } from '../history/commands/SetSelectionCommand';
import type { Layer } from '../Layer';
import type { Selection } from '../Selection';
import { createSurface, drawOnto, readPixels, writePixels, type PixelBlock } from '../surface';
import { stampAffine, warpSelection } from './affineSample';
import { assertLayerSurfaceSize } from './canvasGeometry';
import { cloneBlock, fadeBySelection, layerRect, stampSprite } from './floatPixels';
import { cloneMask, remappedMask, warpedMask } from './layerMask';

export function liveTransformRect(sourceRect: Rect, box: TransformBox): Rect {
  return unionRect(sourceRect, aabbOf(box));
}

export function freeTransformCommand(opts: {
  layer: Layer;
  source: PixelBlock | null;
  sourceRect: Rect;
  box: TransformBox;
  selection: Selection | null;
  label: string;
}): Command | null {
  const shift = integerTranslation(opts.box, opts.sourceRect);
  if (shift?.x === 0 && shift.y === 0) return null;
  const { selection, source, layer, label } = opts;
  if (!selection) {
    if (shift) return translateLayer(layer, shift, label);
    return source ? resampleLayer({ ...opts, source }) : null;
  }
  const mask = new SetSelectionCommand({
    before: selection,
    after: shift
      ? selection.translate(shift.x, shift.y)
      : warpSelection(selection, opts.sourceRect, opts.box),
    label,
  });
  if (!source) return mask;
  const pixels = shift
    ? translateSelectionPixels({ ...opts, source, selection }, shift)
    : resampleSelection({ ...opts, source, selection });
  return new CompositeCommand(label, [pixels, mask]);
}

function translateLayer(layer: Layer, offset: { x: number; y: number }, label: string): Command {
  if (layer.isText) {
    return new ReplaceSurfaceCommand({
      layerId: layer.id,
      before: snapshotSurface(layer),
      after: {
        surface: layer.surface,
        x: layer.x + offset.x,
        y: layer.y + offset.y,
        mask: cloneMask(layer.mask),
        text: layer.text,
      },
      label,
    });
  }
  const before = snapshotLayerProps(layer);
  return new SetLayerPropsCommand({
    layerId: layer.id,
    before,
    after: { ...before, x: before.x + offset.x, y: before.y + offset.y },
    label,
  });
}

function translateSelectionPixels(
  opts: {
    layer: Layer;
    source: PixelBlock;
    sourceRect: Rect;
    box: TransformBox;
    selection: Selection;
    label: string;
  },
  offset: { x: number; y: number },
): Command {
  const dest = {
    ...opts.sourceRect,
    x: opts.sourceRect.x + offset.x,
    y: opts.sourceRect.y + offset.y,
  };
  const bounds = layerRect(opts.layer);
  const inside = intersectRect(bounds, dest);
  if (!inside || inside.width !== dest.width || inside.height !== dest.height) {
    return resampleSelection(opts);
  }
  const union = unionRect(intersectRect(bounds, opts.sourceRect), inside);
  const before = readPixels(opts.layer.surface, {
    ...union,
    x: union.x - bounds.x,
    y: union.y - bounds.y,
  });
  const after = cloneBlock(before);
  fadeBySelection(after, union, opts.selection);
  stampSprite(after, union, opts.source, dest);
  return new PixelPatchCommand({
    layerId: opts.layer.id,
    rect: union,
    before,
    after,
    label: opts.label,
    text: opts.layer.text,
  });
}

function resampleLayer(opts: {
  layer: Layer;
  source: PixelBlock;
  sourceRect: Rect;
  box: TransformBox;
  label: string;
}): Command {
  const aabb = aabbOf(opts.box);
  const width = Math.max(1, aabb.width);
  const height = Math.max(1, aabb.height);
  assertLayerSurfaceSize(width, height);
  const surface = createSurface(width, height);
  const pixels = readPixels(surface, { x: 0, y: 0, width, height });
  stampAffine(pixels, aabb, opts.source, opts.sourceRect, opts.box);
  writePixels(surface, pixels, 0, 0);
  return new ReplaceSurfaceCommand({
    layerId: opts.layer.id,
    before: snapshotSurface(opts.layer),
    after: { surface, x: aabb.x, y: aabb.y, mask: warpedMask(opts.layer, opts.box, aabb) },
    label: opts.label,
  });
}

function resampleSelection(opts: {
  layer: Layer;
  source: PixelBlock;
  sourceRect: Rect;
  box: TransformBox;
  selection: Selection;
  label: string;
}): Command {
  const aabb = aabbOf(opts.box);
  const union = unionRect(layerRect(opts.layer), aabb);
  const width = Math.max(1, union.width);
  const height = Math.max(1, union.height);
  assertLayerSurfaceSize(width, height);
  const surface = createSurface(width, height);
  drawOnto(surface, opts.layer.surface, opts.layer.x - union.x, opts.layer.y - union.y);
  const pixels = readPixels(surface, { x: 0, y: 0, width, height });
  fadeBySelection(pixels, union, opts.selection);
  stampAffine(pixels, union, opts.source, opts.sourceRect, opts.box);
  writePixels(surface, pixels, 0, 0);
  return new ReplaceSurfaceCommand({
    layerId: opts.layer.id,
    before: snapshotSurface(opts.layer),
    after: {
      surface,
      x: union.x,
      y: union.y,
      mask: remappedMask(opts.layer, { x: union.x, y: union.y, width, height }),
    },
    label: opts.label,
  });
}
