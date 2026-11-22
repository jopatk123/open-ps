import { aabbOf, integerTranslation, type TransformBox } from '../../lib/affine';
import { unionRect, type Rect } from '../../lib/geometry';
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
import { cloneBlock, eraseSprite, layerRect, moveUnionRect, stampSprite } from './floatPixels';

export function liveTransformRect(sourceRect: Rect, box: TransformBox): Rect {
  return unionRect(sourceRect, aabbOf(box));
}

export function freeTransformCommand(opts: {
  layer: Layer;
  source: PixelBlock;
  sourceRect: Rect;
  box: TransformBox;
  selection: Selection | null;
  label: string;
}): Command | null {
  const shift = integerTranslation(opts.box, opts.sourceRect);
  const selection = opts.selection;
  if (shift) {
    if (shift.x === 0 && shift.y === 0) return null;
    return selection
      ? translateSelection({ ...opts, selection }, shift)
      : translateLayer(opts.layer, shift, opts.label);
  }
  return selection ? resampleSelection({ ...opts, selection }) : resampleLayer(opts);
}

function translateLayer(layer: Layer, offset: { x: number; y: number }, label: string): Command {
  const before = snapshotLayerProps(layer);
  return new SetLayerPropsCommand({
    layerId: layer.id,
    before,
    after: { ...before, x: before.x + offset.x, y: before.y + offset.y },
    label,
  });
}

function translateSelection(
  opts: {
    layer: Layer;
    source: PixelBlock;
    sourceRect: Rect;
    selection: Selection;
    label: string;
  },
  offset: { x: number; y: number },
): Command | null {
  const dest = {
    ...opts.sourceRect,
    x: opts.sourceRect.x + offset.x,
    y: opts.sourceRect.y + offset.y,
  };
  const union = moveUnionRect(opts.layer, opts.sourceRect, dest);
  const parts: Command[] = [];
  if (union) {
    const local = {
      x: union.x - opts.layer.x,
      y: union.y - opts.layer.y,
      width: union.width,
      height: union.height,
    };
    const before = readPixels(opts.layer.surface, local);
    const after = cloneBlock(before);
    eraseSprite(after, union, opts.source, opts.sourceRect);
    stampSprite(after, union, opts.source, dest);
    parts.push(
      new PixelPatchCommand({
        layerId: opts.layer.id,
        rect: union,
        before,
        after,
        label: opts.label,
      }),
    );
  }
  const next = opts.selection.translate(offset.x, offset.y);
  parts.push(
    new SetSelectionCommand({
      before: opts.selection,
      after: next.isEmpty() ? null : next,
      label: opts.label,
    }),
  );
  return new CompositeCommand(opts.label, parts);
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
    after: { surface, x: aabb.x, y: aabb.y },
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
  eraseSprite(pixels, union, opts.source, opts.sourceRect);
  stampAffine(pixels, union, opts.source, opts.sourceRect, opts.box);
  writePixels(surface, pixels, 0, 0);
  const next = warpSelection(opts.selection, opts.sourceRect, opts.box);
  return new CompositeCommand(opts.label, [
    new ReplaceSurfaceCommand({
      layerId: opts.layer.id,
      before: snapshotSurface(opts.layer),
      after: { surface, x: union.x, y: union.y },
      label: opts.label,
    }),
    new SetSelectionCommand({
      before: opts.selection,
      after: next.isEmpty() ? null : next,
      label: opts.label,
    }),
  ]);
}
