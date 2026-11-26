import type { GroupId } from '../lib/id';
import type { Document } from './Document';

interface GroupSessionState {
  collapsed: Set<GroupId>;
  focusedGroupId: GroupId | null;
}

const states = new WeakMap<Document, GroupSessionState>();

function liveGroupIds(doc: Document): Set<GroupId> {
  return new Set(doc.groups.map((group) => group.id));
}

function stateOf(doc: Document): GroupSessionState {
  let state = states.get(doc);
  if (!state) {
    state = { collapsed: new Set(), focusedGroupId: null };
    states.set(doc, state);
  }
  const live = liveGroupIds(doc);
  for (const id of [...state.collapsed]) {
    if (!live.has(id)) state.collapsed.delete(id);
  }
  if (
    state.focusedGroupId &&
    !doc.groupById(state.focusedGroupId)?.memberIds.includes(doc.activeLayerId)
  ) {
    state.focusedGroupId = null;
  }
  return state;
}

export function collapsedGroupIds(doc: Document): Set<GroupId> {
  return new Set(stateOf(doc).collapsed);
}

export function focusedGroupId(doc: Document): GroupId | null {
  return stateOf(doc).focusedGroupId;
}

export function isGroupFocused(doc: Document): boolean {
  return focusedGroupId(doc) !== null;
}

export function setGroupFocus(doc: Document, groupId: GroupId | null): void {
  const state = stateOf(doc);
  state.focusedGroupId = groupId && liveGroupIds(doc).has(groupId) ? groupId : null;
}

export function toggleGroupCollapsed(doc: Document, groupId: GroupId): void {
  if (!doc.groupById(groupId)) return;
  const state = stateOf(doc);
  if (state.collapsed.has(groupId)) state.collapsed.delete(groupId);
  else state.collapsed.add(groupId);
}

export function expandGroup(doc: Document, groupId: GroupId): void {
  stateOf(doc).collapsed.delete(groupId);
}
