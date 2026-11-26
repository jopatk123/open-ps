import type { Document } from '../document/Document';
import { canMergeDownAt } from '../document/ops/merge';
import type { LayerId } from '../lib/id';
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
  doc: Document | undefined,
  layerId: LayerId | undefined,
): LayerMenuItem[] {
  const layer = layerId && doc ? doc.layerById(layerId) : undefined;
  const index = layerId && doc ? doc.layerIndex(layerId) : -1;
  const hasLayer = !!layer;
  const last = (doc?.layers.length ?? 0) - 1;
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
      disabled: !hasLayer || index < 0 || index === last,
      separatorBefore: true,
    },
    {
      id: 'sendToBack',
      label: S.layers.menuSendToBack,
      disabled: !hasLayer || index <= 0,
      separatorBefore: false,
    },
    {
      id: 'mergeDown',
      label: S.layers.menuMergeDown,
      disabled: !doc || !layerId || !canMergeDownAt(doc, layerId),
      separatorBefore: true,
    },
    {
      id: 'delete',
      label: S.layers.menuDelete,
      disabled: !hasLayer || (doc?.layers.length ?? 0) <= 1,
      separatorBefore: false,
    },
  ];
}
