import type { LayerId } from '../../lib/id';
import type { Document } from '../Document';
import { focusedGroupId } from '../groupSession';
import { CompositeCommand, type Command } from '../history/Command';
import { AddLayerCommand } from '../history/commands/AddLayerCommand';
import { SetGroupsCommand } from '../history/commands/SetGroupsCommand';
import type { Layer } from '../Layer';
import { groupOfLayer, withMembersAdded } from './layerGroups';

export function insertLayerAboveCommand(
  doc: Document,
  opts: { layer: Layer; label: string; numberDelta: number; aboveId?: LayerId },
): Command {
  const aboveId = opts.aboveId ?? doc.activeLayerId;
  const focused = opts.aboveId === undefined ? focusedGroupId(doc) : null;
  const focusedGroup = focused ? doc.groupById(focused) : undefined;
  const anchor = focusedGroup?.memberIds.at(-1) ?? aboveId;
  const add = new AddLayerCommand({
    ...opts,
    index: doc.layerIndex(anchor) + 1,
    prevActiveId: doc.activeLayerId,
  });
  const group = focusedGroup ? undefined : groupOfLayer(doc.groups, aboveId);
  if (!group) return add;
  return new CompositeCommand(opts.label, [
    add,
    new SetGroupsCommand({
      before: doc.groups,
      after: withMembersAdded(doc.groups, group.id, opts.layer.id, aboveId),
      label: opts.label,
    }),
  ]);
}
