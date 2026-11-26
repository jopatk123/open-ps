import { canDeleteLayerIds, canReorderLayerIds, layerLocked } from '../document/ops/layerLock';
import { canMergeDownAt } from '../document/ops/merge';
import { moveSelectedToEdge, sameLayerOrder } from '../document/ops/layerOrder';
import type { LayerId } from '../lib/id';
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
  | 'delete';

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
  const selected = doc?.selectedLayerIds ?? [];
  const acting = layerId && selected.includes(layerId) ? selected : layerId ? [layerId] : [];
  return canDeleteLayerIds(layers, acting);
}

export function layerMenuItems(
  doc: DocumentSummary | null | undefined,
  layerId: LayerId | undefined,
): LayerMenuItem[] {
  const layers = doc?.layers ?? [];
  const index = layers.findIndex((layer) => layer.id === layerId);
  const hasLayer = index >= 0;
  const stack = layers.map((layer) => layer.id);
  const selected = doc?.selectedLayerIds ?? [];
  const acting = layerId && selected.includes(layerId) ? selected : layerId ? [layerId] : [];
  const locked = hasLayer && layerLocked(layers[index]);
  const reorderBlocked = !hasLayer || !canReorderLayerIds(layers, acting);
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
      id: 'bringToFront',
      label: S.layers.menuBringToFront,
      disabled: reorderBlocked || sameLayerOrder(stack, moveSelectedToEdge(stack, acting, 'front')),
      separatorBefore: true,
    },
    {
      id: 'sendToBack',
      label: S.layers.menuSendToBack,
      disabled: reorderBlocked || sameLayerOrder(stack, moveSelectedToEdge(stack, acting, 'back')),
      separatorBefore: false,
    },
    {
      id: 'mergeDown',
      label: S.layers.menuMergeDown,
      disabled: !canMergeDownAt(layers, index),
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
