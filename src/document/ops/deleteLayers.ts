import type { Document } from '../Document';
import { CompositeCommand, type Command } from '../history/Command';
import { RemoveLayerCommand } from '../history/commands/RemoveLayerCommand';
import { SetGroupsCommand } from '../history/commands/SetGroupsCommand';
import { pruneGroups } from './layerGroups';
import { canDeleteLayerIds } from './layerLock';
import type { LayerId } from '../../lib/id';

export function deleteLayersCommand(
  doc: Document,
  acting: LayerId[],
  label: string,
): Command | null {
  if (!canDeleteLayerIds(doc.layers, acting)) return null;
  const deleteSet = new Set(acting);
  if (deleteSet.size >= doc.layers.length) deleteSet.delete(doc.layers[0]!.id);
  if (deleteSet.size === 0) return null;
  let nextActive = doc.activeLayerId;
  if (deleteSet.has(nextActive)) {
    const minIdx = Math.min(
      ...[...deleteSet].map((id) => doc.layerIndex(id)).filter((index) => index >= 0),
    );
    nextActive =
      [...doc.layers.slice(0, minIdx)].reverse().find((layer) => !deleteSet.has(layer.id))?.id ??
      doc.layers.find((layer) => !deleteSet.has(layer.id))?.id ??
      nextActive;
  }
  const parts: Command[] = [...deleteSet]
    .sort((a, b) => doc.layerIndex(b) - doc.layerIndex(a))
    .map(
      (id) =>
        new RemoveLayerCommand({
          layerId: id,
          nextActiveId: nextActive,
          label,
        }),
    );
  if (parts.length === 0) return null;
  const remaining = doc.layers.filter((layer) => !deleteSet.has(layer.id)).map((layer) => layer.id);
  const afterGroups = pruneGroups(doc.groups, remaining);
  if (doc.groups.length > 0) {
    parts.unshift(
      new SetGroupsCommand({
        before: doc.groups,
        after: afterGroups,
        label,
      }),
    );
  }
  return parts.length === 1 ? parts[0]! : new CompositeCommand(label, parts);
}
