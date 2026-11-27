import type { LayerId } from '../../lib/id';
import type { Document } from '../Document';
import { focusedGroupId } from '../groupSession';
import { CompositeCommand, type Command } from '../history/Command';
import { AddLayerCommand } from '../history/commands/AddLayerCommand';
import { SetGroupsCommand } from '../history/commands/SetGroupsCommand';
import type { Layer } from '../Layer';
import type { LayerGroup } from '../LayerGroup';
import { groupOfLayer, withMembersAdded } from './layerGroups';

export function planLayerInsertion(
  doc: Document,
  layers: readonly Layer[],
  opts: { aboveId?: LayerId; group?: LayerGroup } = {},
): { index: number; groups: readonly LayerGroup[] } {
  const aboveId = opts.aboveId ?? doc.activeLayerId;
  const focused = opts.aboveId === undefined ? focusedGroupId(doc) : null;
  const container = groupOfLayer(doc.groups, aboveId);
  const outside = !!opts.group || container?.id === focused;
  const anchor = outside ? (container?.memberIds.at(-1) ?? aboveId) : aboveId;
  const index = doc.layerIndex(anchor) + 1;
  if (opts.group) return { index, groups: [...doc.groups, opts.group] };
  if (!container || outside) return { index, groups: doc.groups };
  return {
    index,
    groups: withMembersAdded(
      doc.groups,
      container.id,
      layers.map((layer) => layer.id),
      aboveId,
    ),
  };
}

export function insertLayersCommand(
  doc: Document,
  layers: readonly Layer[],
  plan: ReturnType<typeof planLayerInsertion>,
  label: string,
  numberDelta = 0,
): Command {
  const parts: Command[] = layers.map(
    (layer, i) =>
      new AddLayerCommand({
        layer,
        index: plan.index + i,
        prevActiveId: i > 0 ? layers[i - 1]!.id : doc.activeLayerId,
        numberDelta: i === 0 ? numberDelta : 0,
        label,
      }),
  );
  if (plan.groups !== doc.groups) {
    parts.push(new SetGroupsCommand({ before: doc.groups, after: plan.groups, label }));
  }
  return parts.length === 1 ? parts[0]! : new CompositeCommand(label, parts);
}

export function insertLayerAboveCommand(
  doc: Document,
  opts: { layer: Layer; label: string; numberDelta: number; aboveId?: LayerId },
): Command {
  const layers = [opts.layer];
  return insertLayersCommand(
    doc,
    layers,
    planLayerInsertion(doc, layers, opts),
    opts.label,
    opts.numberDelta,
  );
}
