import { CompositeCommand } from '../document/history/Command';
import { SetGroupsCommand } from '../document/history/commands/SetGroupsCommand';
import { ReorderLayersCommand } from '../document/history/commands/ReorderLayersCommand';
import { expandGroup } from '../document/groupSession';
import { setLayerSelection } from '../document/layerSelection';
import { groupsAreContiguous, type PanelRow } from '../document/ops/layerGroups';
import { sameLayerOrder } from '../document/ops/layerOrder';
import { insertLayersCommand } from '../document/ops/insertLayer';
import { canReorderLayerIds } from '../document/ops/layerLock';
import type { WorkspaceHost } from './workspaceHost';
import { S } from './strings';

export function transferLayers(
  store: WorkspaceHost,
  rows: PanelRow[],
  slot: number,
  into: string | null,
  copy: boolean,
  preview: boolean,
) {
  const doc = store.activeDocument();
  const selected = store.activeSummary?.selectedLayerIds ?? [];
  if (!doc || !canReorderLayerIds(doc.layers, selected) || slot < 0 || slot > rows.length)
    return false;
  const target = rows[slot];
  // 组标题中心明确入组，成员间的普通拖排仍由原排序逻辑处理。
  if (!into && !copy && target?.kind === 'layer' && target.groupId) return false;
  const destination = into ?? (target?.kind === 'layer' ? target.groupId : null);
  const anchor = into
    ? doc.groupById(into)?.memberIds.at(-1)
    : target?.kind === 'group'
      ? target.memberIds.at(-1)
      : target?.id;
  const before = doc.layers.map((l) => l.id);
  const index = anchor ? before.indexOf(anchor) + 1 : 0;
  const moving = new Set(selected);
  const sources = doc.layers.filter((l) => moving.has(l.id));
  const remaining = (id: string) => copy || !moving.has(id);
  const order = before.filter(remaining);
  const at = before.slice(0, index).filter(remaining).length;
  const copies = copy && !preview ? sources.map((l) => l.clone(l.name + S.layers.copySuffix)) : [];
  const ids = copy
    ? sources.map((l, i) => copies[i]?.id ?? 'preview-' + l.id)
    : sources.map((l) => l.id);
  order.splice(at, 0, ...ids);
  const added = new Set(ids);
  const groups = doc.groups.flatMap((g) => {
    const next = g.clone();
    const members = new Set(g.memberIds.filter(remaining));
    next.memberIds = order.filter(
      (id) => members.has(id) || (destination === g.id && added.has(id)),
    );
    return next.memberIds.length ? [next] : [];
  });
  if (!groupsAreContiguous(order, groups)) return false;
  if (
    !copy &&
    sameLayerOrder(order, before) &&
    groups.length === doc.groups.length &&
    groups.every((g, i) => sameLayerOrder(g.memberIds, doc.groups[i]!.memberIds))
  )
    return false;
  if (preview) return true;
  store.commitLayerOpacity();
  if (copy) {
    doc.execute(insertLayersCommand(doc, copies, { index: at, groups }, S.history.duplicateLayer));
    setLayerSelection(doc, ids, doc.activeLayerId);
  } else {
    const label = S.history.reorderLayer;
    // 排序会校验组成员连续性，在同一历史步骤内先解除旧归属再应用新归属。
    doc.execute(
      new CompositeCommand(label, [
        new SetGroupsCommand({ before: doc.groups, after: [], label }),
        new ReorderLayersCommand({ before, after: order, label }),
        new SetGroupsCommand({ before: [], after: groups, label }),
      ]),
    );
  }
  if (destination) expandGroup(doc, destination);
  store.replaceSummary(doc.id);
  return true;
}
