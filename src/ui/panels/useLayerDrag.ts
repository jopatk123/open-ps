import { computed, ref, type Ref } from 'vue';
import { useWorkspaceStore, type LayerSummary } from '../../app/stores/workspace';
import type { GroupId } from '../../lib/id';
import { transferLayers } from '../../app/layerTransfer';
import {
  type PanelRow,
  canReorderLayerIds,
  reorderByPanelDrop,
  sameLayerOrder,
} from '../../app/layerOrder';
const DRAG_THRESHOLD = 4;
const EDGE_SCROLL_PX = 24;
const EDGE_SCROLL_SPEED = 12;

// ---------- 拖动排序 / 拖到"创建新图层"复制 ----------
interface DragState {
  pointerId: number;
  row: HTMLElement;
  layerId: LayerSummary['id'];
  startY: number;
  lastY: number;
  active: boolean;
  overList: boolean;
  /** 插入位置（显示顺序，0..rows.length） */
  insertAt: number;
  overNew: boolean;
  copy: boolean;
  into: string | null;
  collapseOnClick: boolean;
}

export function useLayerDrag(
  list: Ref<HTMLElement | null>,
  newButton: Ref<HTMLButtonElement | null>,
  rows: Ref<PanelRow[]>,
  editingId: Ref<string | null>,
) {
  const workspace = useWorkspaceStore();
  const tab = computed(() => workspace.activeSummary);
  const active = computed(() => workspace.activeLayer);
  const selectedIds = computed(() => new Set(tab.value?.selectedLayerIds));
  const focusedGroupId = computed(() => tab.value?.focusedGroupId ?? null);
  const stack = computed(() => tab.value?.layers.map((layer) => layer.id) ?? []);
  const canReorderSelected = computed(() => {
    const layers = tab.value?.layers ?? [];
    if (focusedGroupId.value) {
      const members = tab.value?.groups.find(
        (group) => group.id === focusedGroupId.value,
      )?.memberIds;
      return canReorderLayerIds(layers, members ?? []);
    }
    return canReorderLayerIds(layers, tab.value?.selectedLayerIds ?? []);
  });
  const drag = ref<DragState | null>(null);
  let scrollDir = 0;
  let scrollRaf = 0;

  function transfer(d: DragState, preview: boolean) {
    return (
      !focusedGroupId.value &&
      transferLayers(workspace, rows.value, d.insertAt, d.into, d.copy, preview)
    );
  }
  const dropPlan = computed(() => {
    const d = drag.value;
    const doc = tab.value;
    if (!doc || !d?.active || !d.overList || !canReorderSelected.value) return null;
    if (d.copy || d.into) return transfer(d, true) ? 'transfer' : null;
    const next = reorderByPanelDrop({
      stackIds: stack.value,
      groups: doc.groups,
      collapsed: new Set(doc.collapsedGroupIds),
      moving: doc.focusedGroupId
        ? { type: 'group', id: doc.focusedGroupId }
        : { type: 'layers', ids: doc.selectedLayerIds },
      displayInsertAt: d.insertAt,
    });
    if (!next && transfer(d, true)) return 'transfer';
    return !next || sameLayerOrder(stack.value, next) ? null : 'reorder';
  });

  const dropIndex = computed(() => (dropPlan.value ? drag.value!.insertAt : -1));
  function pointerInsertAt(clientY: number): number {
    const children = list.value?.children;
    if (!children) return 0;
    let first = 0;
    let end = children.length;
    while (first < end) {
      const mid = Math.floor((first + end) / 2);
      const row = children[mid]!.getBoundingClientRect();
      if (clientY < row.top + row.height / 2) end = mid;
      else first = mid + 1;
    }
    return first;
  }

  function stopEdgeScroll() {
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    scrollRaf = 0;
    scrollDir = 0;
  }

  function startEdgeScroll() {
    if (scrollRaf) return;
    const step = () => {
      const d = drag.value;
      if (!d?.active || !scrollDir || !list.value) {
        scrollRaf = 0;
        return;
      }
      const previous = list.value.scrollTop;
      list.value.scrollTop += scrollDir * EDGE_SCROLL_SPEED;
      if (list.value.scrollTop === previous) {
        scrollRaf = 0;
        return;
      }
      updateSlot(d);
      scrollRaf = requestAnimationFrame(step);
    };
    scrollRaf = requestAnimationFrame(step);
  }

  function beginRowDrag(e: PointerEvent, id: string, collapseOnClick: boolean) {
    const row = e.currentTarget as HTMLElement;
    row.focus({ preventScroll: true });
    drag.value = {
      pointerId: e.pointerId,
      row,
      layerId: id,
      startY: e.clientY,
      lastY: e.clientY,
      active: false,
      overList: false,
      insertAt: -1,
      overNew: false,
      copy: false,
      into: null,
      collapseOnClick,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragCancel);
    window.addEventListener('keydown', onDragKey, true);
    window.addEventListener('blur', finishDrag);
  }

  function onGroupPointerDown(e: PointerEvent, groupId: GroupId) {
    if (e.button !== 0 || drag.value || editingId.value === groupId) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const already = focusedGroupId.value === groupId;
    if (!already) workspace.selectGroup(groupId);
    beginRowDrag(e, groupId, already);
  }

  function onRowPointerDown(e: PointerEvent, l: LayerSummary) {
    if (e.button !== 0 || drag.value || editingId.value === l.id) return;
    // 数值输入框失焦时才提交，先把输入写回原图层。
    if (l.id !== active.value?.id && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const toggle = e.ctrlKey || e.metaKey;
    const range = e.shiftKey && !toggle;
    const already = selectedIds.value.has(l.id) && !focusedGroupId.value;
    if (toggle) workspace.selectLayer(l.id, 'toggle');
    else if (range) workspace.selectLayer(l.id, 'range');
    else if (!already) workspace.selectLayer(l.id, 'exclusive');
    if (toggle || range) {
      (e.currentTarget as HTMLElement).focus({ preventScroll: true });
      return;
    }
    beginRowDrag(e, l.id, already);
  }

  function onDragKey(e: KeyboardEvent) {
    if (e.code !== 'Escape' || !drag.value) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cancelDrag();
  }

  function onDragMove(e: PointerEvent) {
    const d = drag.value;
    if (!d || d.pointerId !== e.pointerId) return;
    if (!d.active) {
      if (Math.abs(e.clientY - d.startY) < DRAG_THRESHOLD) return;
      if (!d.row.isConnected) {
        cancelDrag();
        return;
      }
      d.row.setPointerCapture(d.pointerId);
      d.active = true;
    }
    const direction = updateDropTarget(d, e);
    if (!direction) {
      stopEdgeScroll();
      return;
    }
    scrollDir = direction;
    startEdgeScroll();
  }

  function containsPointer(box: DOMRect | undefined, { clientX, clientY }: PointerEvent): boolean {
    return (
      !!box &&
      clientX >= box.left &&
      clientX < box.right &&
      clientY >= box.top &&
      clientY < box.bottom
    );
  }

  function updateSlot(d: DragState) {
    d.insertAt = pointerInsertAt(d.lastY);
    d.into = null;
    if (focusedGroupId.value) return;
    for (const i of [d.insertAt - 1, d.insertAt]) {
      const row = rows.value[i];
      if (row?.kind !== 'group') continue;
      const box = list.value?.children[i]?.getBoundingClientRect();
      if (box && Math.abs(d.lastY - box.top - box.height / 2) < box.height * 0.3) d.into = row.id;
    }
  }

  function updateDropTarget(d: DragState, e: PointerEvent): number {
    d.lastY = e.clientY;
    d.overNew = containsPointer(newButton.value?.getBoundingClientRect(), e);
    const box = list.value?.getBoundingClientRect();
    d.overList = containsPointer(box, e);
    if (!box || !d.overList || !canReorderSelected.value) return 0;
    d.copy = e.altKey && !focusedGroupId.value;
    updateSlot(d);
    if (e.clientY < box.top + EDGE_SCROLL_PX) return -1;
    if (e.clientY > box.bottom - EDGE_SCROLL_PX) return 1;
    return 0;
  }

  function cancelDrag() {
    const d = drag.value;
    drag.value = null;
    stopEdgeScroll();
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragCancel);
    window.removeEventListener('keydown', onDragKey, true);
    window.removeEventListener('blur', finishDrag);
    if (d?.active && d.row.hasPointerCapture(d.pointerId)) d.row.releasePointerCapture(d.pointerId);
  }

  function onDragCancel(e: PointerEvent) {
    if (drag.value?.pointerId === e.pointerId) cancelDrag();
  }

  function onLostCapture(e: PointerEvent) {
    if (drag.value?.pointerId === e.pointerId) finishDrag();
  }

  function onDragUp(e: PointerEvent) {
    const d = drag.value;
    if (!d || d.pointerId !== e.pointerId) return;
    if (!d.active) {
      cancelDrag();
      if (d.collapseOnClick && selectedIds.value.has(d.layerId) && !focusedGroupId.value) {
        workspace.selectLayer(d.layerId, 'exclusive');
      }
      return;
    }
    updateDropTarget(d, e);
    finishDrag();
  }

  function finishDrag() {
    const plan = dropPlan.value;
    const d = drag.value;
    cancelDrag();
    const draggingGroup = focusedGroupId.value === d?.layerId;
    if (!d?.active || (!draggingGroup && !selectedIds.value.has(d.layerId))) return;
    if (d.overNew) {
      if (!draggingGroup) workspace.duplicateLayer(d.layerId);
      return;
    }
    if (plan === 'transfer') transfer(d, false);
    else if (plan === 'reorder') workspace.dropSelectedLayers(d.insertAt);
  }

  return {
    drag,
    dropIndex,
    cancelDrag,
    onRowPointerDown,
    onGroupPointerDown,
    onLostCapture,
    selectedIds,
    focusedGroupId,
  };
}
