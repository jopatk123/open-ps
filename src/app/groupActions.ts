import { CompositeCommand } from '../document/history/Command';
import {
  ReorderLayersCommand,
  shouldReorderLayers,
} from '../document/history/commands/ReorderLayersCommand';
import { SetGroupsCommand } from '../document/history/commands/SetGroupsCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../document/history/commands/SetLayerPropsCommand';
import {
  collapsedGroupIds,
  focusedGroupId,
  setGroupFocus,
  toggleGroupCollapsed,
} from '../document/groupSession';
import { setMaskEditLayer } from '../document/maskSession';
import { selectedLayerIds, setLayerSelection } from '../document/layerSelection';
import {
  canGroupLayerIds,
  canUngroupUnlocked,
  createGroupFromIds,
  groupOfLayer,
  groupsAreContiguous,
  ungroupById,
  withGroupName,
  withGroupVisible,
} from '../document/ops/layerGroups';
import { canReorderLayerIds } from '../document/ops/layerLock';
import type { GroupId, LayerId } from '../lib/id';
import { S } from './strings';
import type { WorkspaceHost } from './workspaceHost';

export function selectGroup(store: WorkspaceHost, groupId: GroupId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const group = doc?.groupById(groupId);
  if (!doc || !group) return;
  const active = group.memberIds.includes(doc.activeLayerId)
    ? doc.activeLayerId
    : group.memberIds.at(-1);
  if (!active) return;
  doc.selectLayer(active);
  setLayerSelection(doc, [active], active);
  setGroupFocus(doc, groupId);
  setMaskEditLayer(doc, null);
  store.replaceSummary(doc.id);
}

export function toggleCollapsed(store: WorkspaceHost, groupId: GroupId): void {
  const doc = store.activeDocument();
  if (!doc?.groupById(groupId)) return;
  toggleGroupCollapsed(doc, groupId);
  store.replaceSummary(doc.id);
}

export function toggleGroupVisibility(store: WorkspaceHost, groupId: GroupId): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const group = doc?.groupById(groupId);
  if (!doc || !group) return;
  doc.execute(
    new SetGroupsCommand({
      before: doc.groups,
      after: withGroupVisible(doc.groups, groupId, !group.visible),
      label: S.history.groupVisibility,
    }),
  );
}

export function renameGroup(store: WorkspaceHost, groupId: GroupId, name: string): void {
  store.commitLayerOpacity();
  const trimmed = name.trim();
  const doc = store.activeDocument();
  const group = doc?.groupById(groupId);
  if (!doc || !group || !trimmed || trimmed === group.name) return;
  doc.execute(
    new SetGroupsCommand({
      before: doc.groups,
      after: withGroupName(doc.groups, groupId, trimmed),
      label: S.history.renameGroup,
    }),
  );
}

export function canGroupCurrent(store: WorkspaceHost): boolean {
  const doc = store.activeDocument();
  if (!doc || focusedGroupId(doc)) return false;
  return canGroupLayerIds(doc.layers, doc.groups, selectedLayerIds(doc));
}

export function groupSelectedLayers(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || focusedGroupId(doc)) return;
  const ids = selectedLayerIds(doc);
  const after = createGroupFromIds(
    doc.layers,
    doc.groups,
    ids,
    S.layers.groupName(doc.nextGroupNumber),
  );
  if (!after) return;
  const created = after.at(-1);
  doc.execute(
    new SetGroupsCommand({
      before: doc.groups,
      after,
      nextGroupDelta: 1,
      label: S.history.groupLayers,
    }),
  );
  if (created) selectGroup(store, created.id);
}

export function targetUngroupId(store: WorkspaceHost): GroupId | null {
  const doc = store.activeDocument();
  if (!doc) return null;
  const focused = focusedGroupId(doc);
  if (focused && canUngroupUnlocked(doc.layers, doc.groupById(focused))) return focused;
  if (focused) return null;
  const ids = selectedLayerIds(doc);
  const group = groupOfLayer(doc.groups, doc.activeLayerId);
  if (!group || ids.some((id) => groupOfLayer(doc.groups, id)?.id !== group.id)) return null;
  return canUngroupUnlocked(doc.layers, group) ? group.id : null;
}

export function ungroupCurrent(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const groupId = targetUngroupId(store);
  const group = groupId ? doc?.groupById(groupId) : undefined;
  if (!doc || !group) return;
  const parts = [];
  if (!group.visible) {
    for (const id of group.memberIds) {
      const layer = doc.layerById(id);
      if (!layer?.visible) continue;
      const before = snapshotLayerProps(layer);
      parts.push(
        new SetLayerPropsCommand({
          layerId: id,
          before,
          after: { ...before, visible: false },
          label: S.history.ungroupLayers,
        }),
      );
    }
  }
  parts.push(
    new SetGroupsCommand({
      before: doc.groups,
      after: ungroupById(doc.groups, group.id),
      label: S.history.ungroupLayers,
    }),
  );
  doc.execute(
    parts.length === 1 ? parts[0]! : new CompositeCommand(S.history.ungroupLayers, parts),
  );
  setGroupFocus(doc, null);
  store.replaceSummary(doc.id);
}

export function collapsedIds(store: WorkspaceHost): Set<GroupId> {
  const doc = store.activeDocument();
  return doc ? collapsedGroupIds(doc) : new Set();
}

export function reorderDocumentLayers(
  store: WorkspaceHost,
  acting: readonly LayerId[],
  order: readonly LayerId[],
): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  if (!doc || !canReorderLayerIds(doc.layers, acting)) return;
  const before = doc.layers.map((layer) => layer.id);
  if (!shouldReorderLayers(before, order) || !groupsAreContiguous(order, doc.groups)) return;
  doc.execute(new ReorderLayersCommand({ before, after: order, label: S.history.reorderLayer }));
}
