import type { GroupId, LayerId } from '../../lib/id';
import { LayerGroup } from '../LayerGroup';
import { idsHaveLocked } from './layerLock';

export interface GroupLayerRef {
  id: LayerId;
  visible?: boolean;
  opacity?: number;
  locked?: boolean;
}

export interface GroupRef {
  id: GroupId;
  name?: string;
  visible?: boolean;
  memberIds: readonly LayerId[];
}

export type TopLevelItem =
  { type: 'layer'; id: LayerId } | { type: 'group'; id: GroupId; memberIds: LayerId[] };

export type PanelRow =
  | {
      kind: 'group';
      id: GroupId;
      name: string;
      visible: boolean;
      collapsed: boolean;
      memberIds: LayerId[];
    }
  | {
      kind: 'layer';
      id: LayerId;
      groupId: GroupId | null;
    };

export function groupOfLayer<T extends GroupRef>(
  groups: readonly T[],
  layerId: LayerId,
): T | undefined {
  return groups.find((group) => group.memberIds.includes(layerId));
}

export function groupHidesLayer(groups: readonly GroupRef[], layerId: LayerId): boolean {
  const group = groupOfLayer(groups, layerId);
  return !!group && !group.visible;
}

export function isEffectivelyVisible(layer: GroupLayerRef, groups: readonly GroupRef[]): boolean {
  return layer.visible !== false && !groupHidesLayer(groups, layer.id);
}

export function pruneGroups(
  groups: readonly LayerGroup[],
  remainingIds: ReadonlySet<LayerId> | readonly LayerId[],
): LayerGroup[] {
  const live = remainingIds instanceof Set ? remainingIds : new Set(remainingIds);
  return groups.flatMap((group) => {
    const memberIds = group.memberIds.filter((id) => live.has(id));
    if (memberIds.length === 0) return [];
    const next = group.clone();
    next.memberIds = memberIds;
    return [next];
  });
}

export function syncGroupMemberOrder(
  stackIds: readonly LayerId[],
  groups: readonly LayerGroup[],
): LayerGroup[] {
  return groups.map((group) => {
    const members = new Set(group.memberIds);
    const next = group.clone();
    next.memberIds = stackIds.filter((id) => members.has(id));
    return next;
  });
}

export function groupsAreContiguous(
  stackIds: readonly LayerId[],
  groups: readonly GroupRef[],
): boolean {
  const owned = new Map<LayerId, GroupId>();
  for (const group of groups) {
    if (group.memberIds.length === 0) return false;
    for (const id of group.memberIds) {
      if (owned.has(id)) return false;
      owned.set(id, group.id);
    }
  }
  for (const group of groups) {
    const indexes = group.memberIds.map((id) => stackIds.indexOf(id));
    if (indexes.some((index) => index < 0)) return false;
    const lo = Math.min(...indexes);
    const hi = Math.max(...indexes);
    if (hi - lo + 1 !== group.memberIds.length) return false;
    for (let i = lo; i <= hi; i++) {
      if (owned.get(stackIds[i]!) !== group.id) return false;
    }
  }
  return true;
}

export function topLevelItems(
  stackIds: readonly LayerId[],
  groups: readonly GroupRef[],
): TopLevelItem[] {
  const byMember = new Map<LayerId, GroupRef>();
  for (const group of groups) {
    for (const id of group.memberIds) byMember.set(id, group);
  }
  const seen = new Set<GroupId>();
  const items: TopLevelItem[] = [];
  for (const id of stackIds) {
    const group = byMember.get(id);
    if (!group) {
      items.push({ type: 'layer', id });
      continue;
    }
    if (seen.has(group.id)) continue;
    seen.add(group.id);
    items.push({ type: 'group', id: group.id, memberIds: [...group.memberIds] });
  }
  return items;
}

export function expandTopLevel(items: readonly TopLevelItem[]): LayerId[] {
  return items.flatMap((item) => (item.type === 'layer' ? [item.id] : item.memberIds));
}

export function panelRows(
  stackIds: readonly LayerId[],
  groups: readonly GroupRef[],
  collapsed: ReadonlySet<GroupId>,
): PanelRow[] {
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const rows: PanelRow[] = [];
  for (const item of [...topLevelItems(stackIds, groups)].reverse()) {
    if (item.type === 'layer') {
      rows.push({ kind: 'layer', id: item.id, groupId: null });
      continue;
    }
    const group = groupById.get(item.id);
    if (!group) continue;
    const folded = collapsed.has(group.id);
    rows.push({
      kind: 'group',
      id: group.id,
      name: group.name ?? '组',
      visible: group.visible !== false,
      collapsed: folded,
      memberIds: [...group.memberIds],
    });
    if (folded) continue;
    for (const id of [...group.memberIds].reverse()) {
      rows.push({ kind: 'layer', id, groupId: group.id });
    }
  }
  return rows;
}

export function visibleLayerIds(rows: readonly PanelRow[]): LayerId[] {
  return rows.flatMap((row) => (row.kind === 'layer' ? [row.id] : []));
}

export function rangeVisibleLayerIds(
  rows: readonly PanelRow[],
  stackIds: readonly LayerId[],
  anchorId: LayerId,
  targetId: LayerId,
): LayerId[] {
  const ids = visibleLayerIds(rows);
  const a = ids.indexOf(anchorId);
  const b = ids.indexOf(targetId);
  if (b < 0) return a < 0 ? [] : [anchorId];
  if (a < 0) return [targetId];
  const lo = Math.min(a, b);
  const picked = new Set(ids.slice(lo, Math.max(a, b) + 1));
  return stackIds.filter((id) => picked.has(id));
}

export function canGroupLayerIds(
  layers: readonly GroupLayerRef[],
  groups: readonly GroupRef[],
  ids: readonly LayerId[],
): boolean {
  if (ids.length === 0) return false;
  const stack = layers.map((layer) => layer.id);
  const unique = [...new Set(ids)];
  if (unique.some((id) => groupOfLayer(groups, id))) return false;
  if (idsHaveLocked(layers, unique)) return false;
  const indexes = unique.map((id) => stack.indexOf(id)).filter((index) => index >= 0);
  if (indexes.length !== unique.length) return false;
  const lo = Math.min(...indexes);
  const hi = Math.max(...indexes);
  return hi - lo + 1 === unique.length;
}

export function canUngroupUnlocked(
  layers: readonly GroupLayerRef[],
  group: GroupRef | undefined,
): boolean {
  return !!group && group.memberIds.length > 0 && !idsHaveLocked(layers, group.memberIds);
}

export function selectionContainer(
  groups: readonly GroupRef[],
  ids: readonly LayerId[],
): { type: 'group'; id: GroupId } | { type: 'top' } | null {
  if (ids.length === 0) return null;
  const containers = new Set(ids.map((id) => groupOfLayer(groups, id)?.id ?? ''));
  if (containers.size !== 1) return null;
  const groupId = [...containers][0];
  return groupId ? { type: 'group', id: groupId } : { type: 'top' };
}

export function moveItemsToEdge<T>(
  items: readonly T[],
  selected: (item: T) => boolean,
  edge: 'front' | 'back',
): T[] {
  const moving = items.filter(selected);
  const rest = items.filter((item) => !selected(item));
  if (moving.length === 0) return [...items];
  return edge === 'front' ? [...rest, ...moving] : [...moving, ...rest];
}

function rowOwner(row: PanelRow): string {
  if (row.kind === 'group') return `g:${row.id}`;
  return row.groupId ? `g:${row.groupId}` : `l:${row.id}`;
}

export function reorderByPanelDrop(opts: {
  stackIds: readonly LayerId[];
  groups: readonly GroupRef[];
  collapsed: ReadonlySet<GroupId>;
  moving: { type: 'group'; id: GroupId } | { type: 'layers'; ids: readonly LayerId[] };
  displayInsertAt: number;
}): LayerId[] | null {
  const rows = panelRows(opts.stackIds, opts.groups, opts.collapsed);
  const target = opts.moving;
  if (target.type === 'group') {
    return dropTopLevel(opts.stackIds, opts.groups, rows, opts.displayInsertAt, (item) => {
      return item.type === 'group' && item.id === target.id;
    });
  }
  const ids = [...new Set(target.ids)];
  const container = selectionContainer(opts.groups, ids);
  if (!container) return null;
  if (container.type === 'group') {
    return dropInsideGroup(
      opts.stackIds,
      opts.groups,
      container.id,
      ids,
      rows,
      opts.displayInsertAt,
    );
  }
  const moving = new Set(ids);
  return dropTopLevel(opts.stackIds, opts.groups, rows, opts.displayInsertAt, (item) => {
    return item.type === 'layer' && moving.has(item.id);
  });
}

function dropTopLevel(
  stackIds: readonly LayerId[],
  groups: readonly GroupRef[],
  rows: readonly PanelRow[],
  displayInsertAt: number,
  selected: (item: TopLevelItem) => boolean,
): LayerId[] | null {
  const items = topLevelItems(stackIds, groups);
  const display = [...items].reverse();
  const moving = display.filter(selected);
  if (moving.length === 0) return null;
  const slot = topLevelInsertSlot(rows, displayInsertAt, selected);
  if (slot == null) return null;
  const rest = display.filter((item) => !selected(item));
  const dest = Math.max(0, Math.min(slot, rest.length));
  rest.splice(dest, 0, ...moving);
  const order = expandTopLevel(rest.reverse());
  return groupsAreContiguous(order, groups) ? order : null;
}

function topLevelInsertSlot(
  rows: readonly PanelRow[],
  displayInsertAt: number,
  selected: (item: TopLevelItem) => boolean,
): number | null {
  const limit = Math.max(0, Math.min(displayInsertAt, rows.length));
  if (rows.length === 0) return 0;
  if (limit > 0 && limit < rows.length && rowOwner(rows[limit - 1]!) === rowOwner(rows[limit]!)) {
    return null;
  }
  let slot = 0;
  for (let i = 0; i < limit; i++) {
    const row = rows[i]!;
    const start = row.kind === 'group' || (row.kind === 'layer' && !row.groupId);
    if (!start) continue;
    const item: TopLevelItem =
      row.kind === 'group'
        ? { type: 'group', id: row.id, memberIds: row.memberIds }
        : { type: 'layer', id: row.id };
    if (!selected(item)) slot += 1;
  }
  return slot;
}

function dropInsideGroup(
  stackIds: readonly LayerId[],
  groups: readonly GroupRef[],
  groupId: GroupId,
  movingIds: readonly LayerId[],
  rows: readonly PanelRow[],
  displayInsertAt: number,
): LayerId[] | null {
  const group = groups.find((item) => item.id === groupId);
  if (!group) return null;
  const moving = new Set(movingIds);
  const memberIndexes = rows.flatMap((row, index) =>
    row.kind === 'layer' && row.groupId === groupId ? [index] : [],
  );
  if (memberIndexes.length === 0) return null;
  const first = memberIndexes[0]!;
  const last = memberIndexes.at(-1)!;
  const insertAt = Math.max(0, Math.min(displayInsertAt, rows.length));
  if (insertAt < first || insertAt > last + 1) return null;
  const displayMembers = [...group.memberIds].reverse();
  const movingDisplay = displayMembers.filter((id) => moving.has(id));
  const rest = displayMembers.filter((id) => !moving.has(id));
  let dest = 0;
  for (let i = first; i < insertAt; i++) {
    const row = rows[i]!;
    if (row.kind === 'layer' && row.groupId === groupId && !moving.has(row.id)) dest += 1;
  }
  rest.splice(Math.max(0, Math.min(dest, rest.length)), 0, ...movingDisplay);
  const nextMembers = rest.reverse();
  const lo = Math.min(...group.memberIds.map((id) => stackIds.indexOf(id)));
  return [...stackIds.slice(0, lo), ...nextMembers, ...stackIds.slice(lo + group.memberIds.length)];
}

export function createGroupFromIds(
  layers: readonly GroupLayerRef[],
  groups: readonly LayerGroup[],
  ids: readonly LayerId[],
  name: string,
): LayerGroup[] | null {
  if (!canGroupLayerIds(layers, groups, ids)) return null;
  const stack = layers.map((layer) => layer.id);
  const unique = [...new Set(ids)];
  const indexes = unique.map((id) => stack.indexOf(id));
  const memberIds = stack.slice(Math.min(...indexes), Math.max(...indexes) + 1);
  return [...groups, new LayerGroup({ name, memberIds })];
}

export function ungroupById(groups: readonly LayerGroup[], groupId: GroupId): LayerGroup[] {
  return groups.filter((group) => group.id !== groupId);
}

export function moveSelectionToEdge(
  stackIds: readonly LayerId[],
  groups: readonly GroupRef[],
  moving: { type: 'group'; id: GroupId } | { type: 'layers'; ids: readonly LayerId[] },
  edge: 'front' | 'back',
): LayerId[] | null {
  if (moving.type === 'group') {
    const items = topLevelItems(stackIds, groups);
    const next = moveItemsToEdge(
      items,
      (item) => item.type === 'group' && item.id === moving.id,
      edge,
    );
    return expandTopLevel(next);
  }
  const ids = [...new Set(moving.ids)];
  const container = selectionContainer(groups, ids);
  if (!container) return null;
  if (container.type === 'group') {
    const group = groups.find((item) => item.id === container.id);
    if (!group) return null;
    const selected = new Set(ids);
    const members = moveItemsToEdge(group.memberIds, (id) => selected.has(id), edge);
    const lo = Math.min(...group.memberIds.map((id) => stackIds.indexOf(id)));
    return [...stackIds.slice(0, lo), ...members, ...stackIds.slice(lo + group.memberIds.length)];
  }
  const selected = new Set(ids);
  const items = topLevelItems(stackIds, groups);
  const next = moveItemsToEdge(
    items,
    (item) => item.type === 'layer' && selected.has(item.id),
    edge,
  );
  return expandTopLevel(next);
}

export function withGroupVisible(
  groups: readonly LayerGroup[],
  groupId: GroupId,
  visible: boolean,
): LayerGroup[] {
  return groups.map((group) => {
    if (group.id !== groupId) return group.clone();
    const next = group.clone();
    next.visible = visible;
    return next;
  });
}

export function withGroupName(
  groups: readonly LayerGroup[],
  groupId: GroupId,
  name: string,
): LayerGroup[] {
  return groups.map((group) => {
    if (group.id !== groupId) return group.clone();
    const next = group.clone();
    next.name = name;
    return next;
  });
}

export function withMembersAdded(
  groups: readonly LayerGroup[],
  groupId: GroupId,
  layerId: LayerId,
  afterId: LayerId,
  stackIds: readonly LayerId[],
): LayerGroup[] {
  return syncGroupMemberOrder(stackIds, groups).map((group) => {
    if (group.id !== groupId) return group;
    const next = group.clone();
    const at = next.memberIds.indexOf(afterId);
    if (at < 0) next.memberIds.push(layerId);
    else next.memberIds.splice(at + 1, 0, layerId);
    return next;
  });
}
