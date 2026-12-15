import type { Adjustment } from '../../lib/adjustments/model';
import { formatZoomPercent } from '../../canvas/Viewport';
import type { Document } from '../../document/Document';
import { collapsedGroupIds, focusedGroupId } from '../../document/groupSession';
import { maskEditLayerId } from '../../document/maskSession';
import { canCreateLayerMask, canInvertLayerMask } from '../../document/ops/layerMask';
import { syncLayerSelection } from '../../document/layerSelection';
import { canMergeDown } from '../../document/ops/merge';
import type { BlendMode } from '../../document/ops/blendModes';
import type { DocumentId, GroupId, LayerId } from '../../lib/id';
import { layerThumbVersion } from '../layerThumbs';
import { S } from '../strings';

export interface LayerSummary {
  id: LayerId;
  name: string;
  visible: boolean;
  /** 0..100，供图层面板显示 */
  opacity: number;
  blendMode: BlendMode;
  x: number;
  y: number;
  adjustment?: Adjustment;
  isText: boolean;
  locked: boolean;
  hasMask: boolean;
  thumbVersion: number;
}

export interface GroupSummary {
  id: GroupId;
  name: string;
  visible: boolean;
  memberIds: LayerId[];
}

export interface DocumentSummary {
  id: DocumentId;
  name: string;
  title: string;
  width: number;
  height: number;
  /** 像素/英寸 */
  resolution: number;
  /** 百分比，如 100、66.67 */
  zoom: number;
  /** 与标签标题一致的缩放文案 */
  zoomLabel: string;
  dirty: boolean;
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
  layers: LayerSummary[];
  groups: GroupSummary[];
  collapsedGroupIds: GroupId[];
  focusedGroupId: GroupId | null;
  editingMaskLayerId: LayerId | null;
  canCreateMask: boolean;
  canInvertMask: boolean;
  canMergeDown: boolean;
  activeLayerId: LayerId;
  selectedLayerIds: LayerId[];
}

function opacity100(opacity: number): number {
  return Math.max(0, Math.min(100, Math.round(opacity * 100)));
}

export function viewSummaryOf(
  doc: Document,
): Pick<DocumentSummary, 'title' | 'zoom' | 'zoomLabel'> {
  const zoomLabel = formatZoomPercent(doc.view.zoom);
  const title = S.tabs.title(doc.name, zoomLabel, doc.activeLayer?.name ?? '');
  return {
    zoom: Number(zoomLabel),
    zoomLabel,
    title: doc.dirty ? title + S.tabs.dirtyMark : title,
  };
}

export function summaryOf(doc: Document): DocumentSummary {
  const selectedLayerIds = syncLayerSelection(doc);
  return {
    ...viewSummaryOf(doc),
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    resolution: doc.resolution,
    dirty: doc.dirty,
    hasSelection: doc.selection !== null,
    canUndo: doc.history.canUndo,
    canRedo: doc.history.canRedo,
    undoLabel: doc.history.undoLabel,
    redoLabel: doc.history.redoLabel,
    layers: doc.layers.map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      opacity: opacity100(l.opacity),
      blendMode: l.blendMode,
      x: l.x,
      y: l.y,
      adjustment: l.adjustment,
      isText: l.isText,
      locked: l.locked,
      hasMask: !!l.mask || !!l.adjustment,
      thumbVersion: layerThumbVersion(doc.id, l.id),
    })),
    groups: doc.groups.map((group) => ({
      id: group.id,
      name: group.name,
      visible: group.visible,
      memberIds: [...group.memberIds],
    })),
    collapsedGroupIds: [...collapsedGroupIds(doc)],
    focusedGroupId: focusedGroupId(doc),
    editingMaskLayerId: maskEditLayerId(doc),
    canCreateMask:
      !focusedGroupId(doc) && canCreateLayerMask(doc.layers, selectedLayerIds, doc.selection),
    canInvertMask: !focusedGroupId(doc) && canInvertLayerMask(doc.layers, selectedLayerIds),
    canMergeDown: canMergeDown(doc),
    activeLayerId: doc.activeLayerId,
    selectedLayerIds,
  };
}
