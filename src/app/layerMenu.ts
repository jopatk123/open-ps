import { canMergeDownAt } from '../document/ops/merge';
import { moveSelectedToEdge, sameLayerOrder } from '../document/ops/layerOrder';
import type { LayerId } from '../lib/id';
import type { DocumentSummary } from './stores/workspaceSummary';
import { S } from './strings';

export type LayerMenuCommand =
  'rename' | 'duplicate' | 'duplicateTo' | 'bringToFront' | 'sendToBack' | 'mergeDown' | 'delete';

export interface LayerMenuItem {
  id: LayerMenuCommand;
  label: string;
  disabled: boolean;
  separatorBefore: boolean;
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
  return [
    { id: 'rename', label: S.layers.menuRename, disabled: !hasLayer, separatorBefore: false },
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
      disabled: !hasLayer || sameLayerOrder(stack, moveSelectedToEdge(stack, acting, 'front')),
      separatorBefore: true,
    },
    {
      id: 'sendToBack',
      label: S.layers.menuSendToBack,
      disabled: !hasLayer || sameLayerOrder(stack, moveSelectedToEdge(stack, acting, 'back')),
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
      disabled: !hasLayer || layers.length <= 1,
      separatorBefore: false,
    },
  ];
}
