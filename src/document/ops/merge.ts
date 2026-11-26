import { intersectRect, unionRect } from '../../lib/geometry';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { AddLayerCommand } from '../history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../history/commands/RemoveLayerCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import { Layer } from '../Layer';
import { createSurface, readPixels } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';
import { compositeLayers } from './compositeLayers';
import { layerRect } from './floatPixels';

export function canMergeDownAt(
  layers: readonly Pick<Layer, 'visible' | 'locked'>[],
  index: number,
): boolean {
  const top = layers[index];
  const below = layers[index - 1];
  return index > 0 && !!top?.visible && !!below?.visible && !top.locked && !below.locked;
}

export function canMergeDown(doc: Document): boolean {
  return canMergeDownAt(doc.layers, doc.layerIndex(doc.activeLayerId));
}

export function canStampVisible(doc: Document): boolean {
  return doc.layers.some((layer) => layer.visible);
}

export function canMergeVisible(doc: Document): boolean {
  return (
    doc.layers.length >= 2 &&
    doc.layers.some((layer) => layer.visible) &&
    !doc.layers.some((layer) => layer.locked)
  );
}

export function mergeDownCommand(doc: Document, label: string): Command | null {
  if (!canMergeDown(doc)) return null;
  const i = doc.layerIndex(doc.activeLayerId);
  const top = doc.layers[i]!;
  const below = doc.layers[i - 1]!;
  const merged = stampLayers([below, top]);
  const baked = new Layer({
    id: below.id,
    name: below.name,
    width: merged.surface.width,
    height: merged.surface.height,
    ...merged,
  });
  if (!preservesAppearance(doc, i, baked)) return null;
  return new CompositeCommand(label, [
    new ReplaceSurfaceCommand({
      layerId: below.id,
      before: snapshotSurface(below),
      after: merged,
      label,
    }),
    new SetLayerPropsCommand({
      layerId: below.id,
      before: snapshotLayerProps(below),
      after: snapshotLayerProps(baked),
      label,
    }),
    new RemoveLayerCommand({
      layerId: top.id,
      nextActiveId: below.id,
      label,
    }),
  ]);
}

function preservesAppearance(doc: Document, topIndex: number, baked: Layer): boolean {
  const affected = intersectRect(layerRect(baked), {
    x: 0,
    y: 0,
    width: doc.width,
    height: doc.height,
  });
  if (!affected) return true;

  // 正常混合也会受 8 位通道取整影响，只比较两层可能改变的区域。
  const after = [...doc.layers.slice(0, topIndex - 1), baked, ...doc.layers.slice(topIndex + 1)];
  const rows = Math.min(affected.height, Math.floor((512 * 512) / affected.width));
  const scratch = createSurface(affected.width, rows);
  for (let offset = 0; offset < affected.height; offset += rows) {
    const height = Math.min(rows, affected.height - offset);
    const block = { x: affected.x, y: affected.y + offset, width: affected.width, height };
    const origin = { originX: block.x, originY: block.y };
    const local = { x: 0, y: 0, width: block.width, height };
    compositeLayers(doc.layers, scratch, block, origin);
    const beforePixels = readPixels(scratch, local).data;
    compositeLayers(after, scratch, block, origin);
    const afterPixels = readPixels(scratch, local).data;
    for (let i = 0; i < beforePixels.length; i++) {
      if (beforePixels[i] !== afterPixels[i]) return false;
    }
  }
  return true;
}

export function mergeVisibleCommand(doc: Document, label: string): Command | null {
  if (!canMergeVisible(doc)) return null;
  const visible = doc.layers.filter((l) => l.visible);
  const merged = stampLayers(visible);
  const keep = visible[0]!;
  const parts: Command[] = [
    new ReplaceSurfaceCommand({
      layerId: keep.id,
      before: snapshotSurface(keep),
      after: { surface: merged.surface, x: merged.x, y: merged.y },
      label,
    }),
    new SetLayerPropsCommand({
      layerId: keep.id,
      before: snapshotLayerProps(keep),
      after: {
        ...snapshotLayerProps(keep),
        opacity: 1,
        blendMode: 'normal',
        visible: true,
        x: merged.x,
        y: merged.y,
      },
      label,
    }),
  ];
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i]!;
    if (layer.id === keep.id) continue;
    parts.push(
      new RemoveLayerCommand({
        layerId: layer.id,
        nextActiveId: keep.id,
        label,
      }),
    );
  }
  return new CompositeCommand(label, parts);
}

export function stampVisibleCommand(doc: Document, label: string, name: string): Command | null {
  if (!canStampVisible(doc)) return null;
  const visible = doc.layers.filter((layer) => layer.visible);
  const bounds = { x: 0, y: 0, width: doc.width, height: doc.height };
  const surface = createSurface(bounds.width, bounds.height);
  compositeLayers(visible, surface, bounds);
  const layer = new Layer({
    name,
    width: bounds.width,
    height: bounds.height,
    surface,
  });
  return new AddLayerCommand({
    layer,
    index: doc.layers.length,
    prevActiveId: doc.activeLayerId,
    numberDelta: 1,
    label,
  });
}

function stampLayers(layers: readonly Layer[]): {
  surface: ReturnType<typeof createSurface>;
  x: number;
  y: number;
} {
  const contributing = layers.filter((l) => l.opacity > 0);
  const bounds =
    contributing.reduce<ReturnType<typeof layerRect> | null>(
      (rect, layer) => unionRect(rect, layerRect(layer)),
      null,
    ) ?? layerRect(layers[0]!);
  assertLayerSurfaceSize(bounds.width, bounds.height);
  const surface = createSurface(bounds.width, bounds.height);
  compositeLayers(contributing, surface, bounds, { originX: bounds.x, originY: bounds.y });
  return { surface, x: bounds.x, y: bounds.y };
}
