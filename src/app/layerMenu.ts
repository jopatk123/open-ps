import { canMergeDownAt } from '../document/ops/merge';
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
      disabled: !hasLayer || index === layers.length - 1,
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
