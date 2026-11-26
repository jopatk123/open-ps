import { canDeleteLayerIds, canReorderLayerIds, layerLocked } from '../document/ops/layerLock';
import { canMergeDownAt } from '../document/ops/merge';
import {
  canGroupLayerIds,
  canUngroupUnlocked,
  groupOfLayer,
  moveSelectionToEdge,
  selectionContainer,
} from '../document/ops/layerGroups';
import { sameLayerOrder } from '../document/ops/layerOrder';
import type { GroupId, LayerId } from '../lib/id';
import type { DocumentSummary } from './stores/workspaceSummary';
import { S } from './strings';

export type LayerMenuCommand =
  | 'rename'
  | 'lock'
  | 'duplicate'
  | 'duplicateTo'
  | 'bringToFront'
  | 'sendToBack'
  | 'mergeDown'
  | 'delete'
  | 'group'
  | 'ungroup'
  | 'createMask'
  | 'invertMask';

export interface LayerMenuItem {
  id: LayerMenuCommand;
  label: string;
  disabled: boolean;
  separatorBefore: boolean;
}

export function canDeleteActingLayers(
  doc: DocumentSummary | null | undefined,
  layerId: LayerId | undefined,
): boolean {
  const layers = doc?.layers ?? [];
  if (doc?.focusedGroupId) {
    const members = doc.groups.find((group) => group.id === doc.focusedGroupId)?.memberIds ?? [];
    return canDeleteLayerIds(layers, members);
  }
  const selected = doc?.selectedLayerIds ?? [];
  const acting = layerId && selected.includes(layerId) ? selected : layerId ? [layerId] : [];
  return canDeleteLayerIds(layers, acting);
}

export function layerMenuItems(
  doc: DocumentSummary | null | undefined,
  layerId: LayerId | undefined,
): LayerMenuItem[] {
  const layers = doc?.layers ?? [];
  const groups = doc?.groups ?? [];
  const index = layers.findIndex((layer) => layer.id === layerId);
  const hasLayer = index >= 0;
  const stack = layers.map((layer) => layer.id);
  const selected = doc?.selectedLayerIds ?? [];
  const acting = layerId && selected.includes(layerId) ? selected : layerId ? [layerId] : [];
  const locked = hasLayer && layerLocked(layers[index]);
  const reorderBlocked = !hasLayer || !canReorderLayerIds(layers, acting);
  const nextFront = moveSelectionToEdge(stack, groups, { type: 'layers', ids: acting }, 'front');
  const nextBack = moveSelectionToEdge(stack, groups, { type: 'layers', ids: acting }, 'back');
  const container = selectionContainer(groups, acting);
  return [
    { id: 'rename', label: S.layers.menuRename, disabled: !hasLayer, separatorBefore: false },
    {
      id: 'lock',
      label: locked ? S.layers.menuUnlock : S.layers.menuLock,
      disabled: !hasLayer,
      separatorBefore: false,
    },
    { id: 'duplicate', label: S.layers.menuDuplicate, disabled: !hasLayer, separatorBefore: false },
    {
      id: 'duplicateTo',
      label: S.layers.menuDuplicateTo,
      disabled: !hasLayer,
      separatorBefore: false,
    },
    {
      id: 'group',
      label: S.layers.menuGroup,
      disabled: !canGroupLayerIds(layers, groups, acting),
      separatorBefore: false,
    },
    {
      id: 'ungroup',
      label: S.layers.menuUngroup,
      disabled:
        container?.type !== 'group' ||
        !canUngroupUnlocked(layers, groupOfLayer(groups, layerId ?? '')),
      separatorBefore: false,
    },
    {
      id: 'createMask',
      label: S.layers.menuCreateMask,
      disabled: !doc?.canCreateMask,
      separatorBefore: true,
    },
    {
      id: 'invertMask',
      label: S.layers.menuInvertMask,
      disabled: !doc?.canInvertMask,
      separatorBefore: false,
    },
    {
      id: 'bringToFront',
      label: S.layers.menuBringToFront,
      disabled: reorderBlocked || !nextFront || sameLayerOrder(stack, nextFront),
      separatorBefore: true,
    },
    {
      id: 'sendToBack',
      label: S.layers.menuSendToBack,
      disabled: reorderBlocked || !nextBack || sameLayerOrder(stack, nextBack),
      separatorBefore: false,
    },
    {
      id: 'mergeDown',
      label: S.layers.menuMergeDown,
      disabled: !canMergeDownAt(layers, index, groups),
      separatorBefore: true,
    },
    {
      id: 'delete',
      label: S.layers.menuDelete,
      disabled: !canDeleteLayerIds(layers, acting),
      separatorBefore: false,
    },
  ];
}

export function groupMenuItems(
  doc: DocumentSummary | null | undefined,
  groupId: GroupId | undefined,
): LayerMenuItem[] {
  const layers = doc?.layers ?? [];
  const groups = doc?.groups ?? [];
  const group = groups.find((item) => item.id === groupId);
  const hasGroup = !!group;
  const stack = layers.map((layer) => layer.id);
  const members = group?.memberIds ?? [];
  const reorderBlocked = !hasGroup || !canReorderLayerIds(layers, members);
  const nextFront = group
    ? moveSelectionToEdge(stack, groups, { type: 'group', id: group.id }, 'front')
    : null;
  const nextBack = group
    ? moveSelectionToEdge(stack, groups, { type: 'group', id: group.id }, 'back')
    : null;
  return [
    { id: 'rename', label: S.layers.menuRenameGroup, disabled: !hasGroup, separatorBefore: false },
    {
      id: 'ungroup',
      label: S.layers.menuUngroup,
      disabled: !canUngroupUnlocked(layers, group),
      separatorBefore: false,
    },
    {
      id: 'bringToFront',
      label: S.layers.menuBringToFront,
      disabled: reorderBlocked || !nextFront || sameLayerOrder(stack, nextFront),
      separatorBefore: true,
    },
    {
      id: 'sendToBack',
      label: S.layers.menuSendToBack,
      disabled: reorderBlocked || !nextBack || sameLayerOrder(stack, nextBack),
      separatorBefore: false,
    },
    {
      id: 'delete',
      label: S.layers.menuDelete,
      disabled: !canDeleteLayerIds(layers, members),
      separatorBefore: true,
    },
  ];
}
