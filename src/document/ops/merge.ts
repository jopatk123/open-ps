import { unionRect } from '../../lib/geometry';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { AddLayerCommand } from '../history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../history/commands/RemoveLayerCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import { Layer } from '../Layer';
import { createSurface, readPixels, type Surface } from '../surface';
import { assertLayerSurfaceSize } from './canvasGeometry';
import { compositeLayers } from './compositeLayers';
import { layerRect } from './floatPixels';

export function canMergeDown(doc: Document): boolean {
  const i = doc.layerIndex(doc.activeLayerId);
  if (i <= 0) return false;
  const top = doc.layers[i];
  const below = doc.layers[i - 1];
  return !!top?.visible && !!below?.visible;
}

export function canStampVisible(doc: Document): boolean {
  return doc.layers.some((layer) => layer.visible);
}

/**
 * 当前实现把两层独立合成后烘焙为正常 / 100%。
 * 若这样放回图层栈会改变画布外观，则不能安全向下合并。
 */
export function mergeDownPreservesAppearance(doc: Document): boolean {
  if (!canMergeDown(doc)) return false;
  const topIndex = doc.layerIndex(doc.activeLayerId);
  const top = doc.layers[topIndex]!;
  const below = doc.layers[topIndex - 1]!;
  if (topIndex === 1 || (top.blendMode === 'normal' && below.blendMode === 'normal')) return true;
  const merged = stampLayers([below, top]);
  const baked = new Layer({
    name: below.name,
    width: merged.surface.width,
    height: merged.surface.height,
    surface: merged.surface,
    x: merged.x,
    y: merged.y,
    opacity: 1,
    blendMode: 'normal',
    visible: true,
  });
  const before = compositeCanvas(doc.layers, doc.width, doc.height);
  const after = compositeCanvas(
    [...doc.layers.slice(0, topIndex - 1), baked, ...doc.layers.slice(topIndex + 1)],
    doc.width,
    doc.height,
  );
  return equalBytes(before, after);
}

export function mergeDownCommand(doc: Document, label: string): Command | null {
  if (!canMergeDown(doc)) return null;
  const i = doc.layerIndex(doc.activeLayerId);
  const top = doc.layers[i]!;
  const below = doc.layers[i - 1]!;
  const merged = stampLayers([below, top]);
  return new CompositeCommand(label, [
    new ReplaceSurfaceCommand({
      layerId: below.id,
      before: snapshotSurface(below),
      after: {
        surface: merged.surface,
        x: merged.x,
        y: merged.y,
      },
      label,
    }),
    new SetLayerPropsCommand({
      layerId: below.id,
      before: snapshotLayerProps(below),
      after: {
        ...snapshotLayerProps(below),
        opacity: 1,
        blendMode: 'normal',
        visible: true,
        x: merged.x,
        y: merged.y,
      },
      label,
    }),
    new RemoveLayerCommand({
      layerId: top.id,
      nextActiveId: below.id,
      label,
    }),
  ]);
}

export function mergeVisibleCommand(doc: Document, label: string): Command | null {
  const visible = doc.layers.filter((l) => l.visible);
  if (doc.layers.length < 2 || visible.length === 0) return null;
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

function compositeCanvas(
  layers: readonly Layer[],
  width: number,
  height: number,
): Uint8ClampedArray {
  const surface: Surface = createSurface(width, height);
  compositeLayers(layers, surface, { x: 0, y: 0, width, height });
  return readPixels(surface, { x: 0, y: 0, width, height }).data;
}

function equalBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
