import { unionRect } from '../../lib/geometry';
import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { RemoveLayerCommand } from '../history/commands/RemoveLayerCommand';
import { ReplaceSurfaceCommand, snapshotSurface } from '../history/commands/ReplaceSurfaceCommand';
import { SetLayerPropsCommand, snapshotLayerProps } from '../history/commands/SetLayerPropsCommand';
import type { Layer } from '../Layer';
import { createSurface } from '../surface';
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
