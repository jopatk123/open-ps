<script setup lang="ts">
import { transferLayers } from '../../app/layerTransfer';
import { loadLayerAlpha } from '../../app/selectionActions';
import { soloVisibility } from '../../app/layerVisibility';
import { useEyeSweep } from './useEyeSweep';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  canDeleteActingLayers,
  groupMenuItems,
  layerMenuItems,
  type LayerMenuCommand,
} from '../../app/layerMenu';
import { canGroupCurrent } from '../../app/groupActions';
import { useUiStore } from '../../app/stores/ui';
import {
  BLEND_MODE_GROUPS,
  useWorkspaceStore,
  type BlendMode,
  type LayerSummary,
} from '../../app/stores/workspace';
import { S } from '../../app/strings';
import {
  canReorderLayerIds,
  panelRows,
  reorderByPanelDrop,
  sameLayerOrder,
} from '../../app/layerOrder';
import type { GroupId, LayerId } from '../../lib/id';
import NumberField from '../controls/NumberField.vue';
import PopupMenu from '../controls/PopupMenu.vue';
import Icon from '../icons/Icon.vue';
import LayerThumb from './LayerThumb.vue';
import MaskThumb from './MaskThumb.vue';

const DRAG_THRESHOLD = 4;
const EDGE_SCROLL_PX = 24;
const EDGE_SCROLL_SPEED = 12;

const workspace = useWorkspaceStore();
const ui = useUiStore();
const tab = computed(() => workspace.activeSummary);
const active = computed(() => workspace.activeLayer);
const rows = computed(() =>
  tab.value
    ? panelRows(
        tab.value.layers.map((layer) => layer.id),
        tab.value.groups,
        new Set(tab.value.collapsedGroupIds),
      )
    : [],
);
const layerById = computed(
  () => new Map(tab.value?.layers.map((layer) => [layer.id, layer]) ?? []),
);
const selectedIds = computed(() => new Set(tab.value?.selectedLayerIds));
const focusedGroupId = computed(() => tab.value?.focusedGroupId ?? null);
const stack = computed(() => tab.value?.layers.map((layer) => layer.id) ?? []);
const canReorderSelected = computed(() => {
  const layers = tab.value?.layers ?? [];
  if (focusedGroupId.value) {
    const members = tab.value?.groups.find((group) => group.id === focusedGroupId.value)?.memberIds;
    return canReorderLayerIds(layers, members ?? []);
  }
  return canReorderLayerIds(layers, tab.value?.selectedLayerIds ?? []);
});
const groupFocused = computed(() => !!focusedGroupId.value);
const propsDisabled = computed(() => !active.value || activeLocked.value || groupFocused.value);

const opacity = computed({
  get: () => active.value?.opacity ?? 100,
  set: (v: number) => {
    if (active.value) workspace.previewLayerOpacity(active.value.id, v);
  },
});

const blendMode = computed({
  get: () => active.value?.blendMode ?? 'normal',
  set: (v: BlendMode) => {
    if (active.value) workspace.setLayerBlendMode(active.value.id, v);
  },
});

const activeLocked = computed(() =>
  tab.value?.layers.some((layer) => selectedIds.value.has(layer.id) && layer.locked),
);
const canDeleteActive = computed(() => canDeleteActingLayers(tab.value, active.value?.id));

const menuItems = computed(() =>
  ui.layerMenu?.groupId
    ? groupMenuItems(tab.value, ui.layerMenu.groupId)
    : layerMenuItems(tab.value, ui.layerMenu?.layerId ?? undefined),
);

// ---------- 重命名 ----------
const editingId = ref<LayerSummary['id'] | null>(null);
const editText = ref('');
const editInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null);

const editingKind = ref<'layer' | 'group'>('layer');

async function startRename(l: LayerSummary) {
  editingKind.value = 'layer';
  editingId.value = l.id;
  editText.value = l.name;
  await nextTick();
  const el = Array.isArray(editInput.value) ? editInput.value[0] : editInput.value;
  el?.focus();
  el?.select();
}

async function startRenameGroup(id: GroupId, name: string) {
  editingKind.value = 'group';
  editingId.value = id;
  editText.value = name;
  await nextTick();
  const el = Array.isArray(editInput.value) ? editInput.value[0] : editInput.value;
  el?.focus();
  el?.select();
}

function commitRename() {
  if (editingId.value !== null) {
    if (editingKind.value === 'group') workspace.renameGroup(editingId.value, editText.value);
    else workspace.renameLayer(editingId.value, editText.value);
  }
  editingId.value = null;
}

function onRenameKeydown(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === 'Enter') commitRename();
  else if (e.key === 'Escape') editingId.value = null;
}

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

const list = ref<HTMLElement | null>(null);
const eyes = useEyeSweep(list);
function onThumbDown(e: PointerEvent, id: LayerId) {
  if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return;
  e.stopPropagation();
  workspace.commitLayerOpacity();
  const doc = workspace.activeDocument();
  const layer = doc?.layerById(id);
  if (doc && layer) loadLayerAlpha(doc, layer);
}

watch(
  [() => tab.value?.id, () => focusedGroupId.value ?? active.value?.id],
  ([, id]) => {
    if (!id || drag.value || editingId.value) return;
    list.value
      ?.querySelector<HTMLElement>(`[data-row-id="${id}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  },
  { flush: 'post' },
);
const newButton = ref<HTMLButtonElement | null>(null);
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

function onListKeydown(e: KeyboardEvent) {
  if (editingId.value || (e.code !== 'ArrowUp' && e.code !== 'ArrowDown')) return;
  e.preventDefault();
  e.stopPropagation();
  if (drag.value?.active) return;
  const delta = e.code === 'ArrowUp' ? -1 : 1;
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-row-id]');
  const currentId = el?.dataset.rowId ?? focusedGroupId.value ?? active.value?.id;
  let current = rows.value.findIndex((row) => row.id === currentId);
  if (current < 0) {
    current = rows.value.findIndex(
      (row) => row.kind === 'group' && row.memberIds.some((id) => id === currentId),
    );
  }
  if (current < 0) return;
  let next = current + delta;
  if (e.shiftKey) {
    while (rows.value[next]?.kind === 'group') next += delta;
  }
  const row = rows.value[next];
  if (!row) return;
  if (row.kind === 'group') workspace.selectGroup(row.id);
  else workspace.selectLayer(row.id, e.shiftKey ? 'range' : 'exclusive');
  void nextTick(() => {
    const el = list.value?.querySelector<HTMLElement>(`[data-row-id="${row.id}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  });
}

const restoreFocus = ref<HTMLElement | null>(null);
const panelMenuBtn = ref<HTMLButtonElement | null>(null);

function openContextMenu(e: MouseEvent, layer: LayerSummary) {
  e.preventDefault();
  cancelDrag();
  if (!selectedIds.value.has(layer.id) || focusedGroupId.value) workspace.selectLayer(layer.id);
  restoreFocus.value = e.currentTarget as HTMLElement;
  ui.openLayerMenu({ source: 'context', layerId: layer.id, x: e.clientX, y: e.clientY });
}

function openGroupContextMenu(e: MouseEvent, groupId: GroupId) {
  e.preventDefault();
  cancelDrag();
  workspace.selectGroup(groupId);
  restoreFocus.value = e.currentTarget as HTMLElement;
  ui.openLayerMenu({
    source: 'context',
    layerId: null,
    groupId,
    x: e.clientX,
    y: e.clientY,
  });
}

function togglePanelMenu() {
  if (ui.layerMenu?.source === 'panel') {
    closeLayerMenu(true);
    return;
  }
  const rect = panelMenuBtn.value?.getBoundingClientRect();
  restoreFocus.value = panelMenuBtn.value;
  ui.openLayerMenu({
    source: 'panel',
    layerId: focusedGroupId.value ? null : (active.value?.id ?? null),
    groupId: focusedGroupId.value,
    x: rect ? rect.left : 0,
    y: rect ? rect.bottom : 0,
  });
}

function closeLayerMenu(shouldRestoreFocus: boolean) {
  if (!ui.layerMenu) return;
  ui.closeLayerMenu();
  if (shouldRestoreFocus) restoreMenuFocus();
  else restoreFocus.value = null;
}

function restoreMenuFocus() {
  const el = restoreFocus.value;
  restoreFocus.value = null;
  (el?.isConnected ? el : panelMenuBtn.value)?.focus({ preventScroll: true });
}

function onMenuActivate(id: string) {
  const groupId = ui.layerMenu?.groupId;
  const layerId = ui.layerMenu?.layerId;
  ui.closeLayerMenu();
  if (groupId) {
    runGroupMenu(id as LayerMenuCommand, groupId);
    return;
  }
  if (!layerId) {
    restoreMenuFocus();
    return;
  }
  runLayerMenu(id as LayerMenuCommand, layerId);
}

function runGroupMenu(id: LayerMenuCommand, groupId: GroupId) {
  switch (id) {
    case 'rename': {
      const group = tab.value?.groups.find((item) => item.id === groupId);
      if (group) void startRenameGroup(group.id, group.name);
      restoreFocus.value = null;
      return;
    }
    case 'ungroup':
      workspace.ungroupCurrent();
      break;
    case 'bringToFront':
      workspace.bringLayerToFront(tab.value?.activeLayerId ?? '');
      break;
    case 'sendToBack':
      workspace.sendLayerToBack(tab.value?.activeLayerId ?? '');
      break;
    case 'delete':
      workspace.deleteLayer(tab.value?.activeLayerId ?? '');
      break;
    default:
      break;
  }
  if (ui.isModalOpen) restoreMenuFocus();
  else void nextTick(restoreMenuFocus);
}

function runLayerMenu(id: LayerMenuCommand, layerId: LayerId) {
  switch (id) {
    case 'rename': {
      const layer = layerById.value.get(layerId);
      if (layer) void startRename(layer);
      restoreFocus.value = null;
      return;
    }
    case 'group':
      workspace.groupSelectedLayers();
      break;
    case 'ungroup':
      workspace.ungroupCurrent();
      break;
    case 'lock':
      workspace.toggleLayerLock(layerId);
      break;
    case 'duplicate':
      workspace.duplicateLayer(layerId);
      break;
    case 'duplicateTo':
      workspace.selectLayer(layerId);
      restoreMenuFocus();
      ui.openDialog('duplicateTo');
      return;
    case 'bringToFront':
      workspace.bringLayerToFront(layerId);
      break;
    case 'sendToBack':
      workspace.sendLayerToBack(layerId);
      break;
    case 'mergeDown':
      workspace.selectLayer(layerId);
      workspace.mergeDown();
      break;
    case 'delete':
      workspace.deleteLayer(layerId);
      break;
    case 'createMask':
      workspace.selectLayer(layerId);
      workspace.createMaskFromSelection();
      break;
    case 'invertMask':
      workspace.selectLayer(layerId);
      workspace.invertActiveMask();
      break;
  }
  if (ui.isModalOpen) restoreMenuFocus();
  else void nextTick(restoreMenuFocus);
}

watch(
  () => workspace.activeDocumentId,
  () => {
    cancelDrag();
    eyes.cancel();
    ui.closeLayerMenu();
    restoreFocus.value = null;
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  cancelDrag();
  ui.closeLayerMenu();
});
</script>

<template>
  <section class="layers-panel" :aria-label="S.layers.panelTitle">
    <div class="panel-tabs">
      <span class="panel-tab active">{{ S.layers.panelTitle }}</span>
      <button
        ref="panelMenuBtn"
        type="button"
        class="panel-menu"
        :title="S.layers.panelMenu"
        :aria-label="S.layers.panelMenu"
        aria-haspopup="menu"
        :aria-expanded="ui.layerMenu?.source === 'panel'"
        @click="togglePanelMenu"
      >
        <Icon name="panelMenu" :size="16" />
      </button>
    </div>

    <div class="layer-props">
      <select
        v-model="blendMode"
        class="ps-select blend"
        data-document-history
        :disabled="propsDisabled"
        :aria-label="S.layers.blendMode"
      >
        <template v-for="(group, gi) in BLEND_MODE_GROUPS" :key="gi">
          <option v-if="gi > 0" disabled>────────</option>
          <option v-for="mode in group" :key="mode" :value="mode">
            {{ S.layers.blendModes[mode] }}
          </option>
        </template>
      </select>
      <NumberField
        :key="active?.id"
        v-model="opacity"
        :label="S.layers.opacity"
        :min="0"
        :max="100"
        suffix="%"
        :width="42"
        slider
        :disabled="propsDisabled"
        @change-end="workspace.commitLayerOpacity()"
      />
    </div>

    <ul
      ref="list"
      class="layer-list"
      :class="{ copying: drag?.active && drag.copy }"
      role="listbox"
      aria-multiselectable="true"
      :aria-label="S.layers.panelTitle"
      @keydown="onListKeydown"
    >
      <li
        v-for="(row, i) in rows"
        :key="row.kind + row.id"
        class="layer-row"
        role="option"
        :class="{
          group: row.kind === 'group',
          nested: row.kind === 'layer' && row.groupId,
          active: row.kind === 'layer' && row.id === active?.id && !focusedGroupId,
          selected:
            row.kind === 'group'
              ? focusedGroupId === row.id
              : selectedIds.has(row.id) && !focusedGroupId,
          dragging:
            drag?.active &&
            ((row.kind === 'group' && focusedGroupId === row.id) ||
              (row.kind === 'layer' && selectedIds.has(row.id) && !focusedGroupId)),
          'drop-target': drag?.into === row.id && dropIndex >= 0,
          'drop-before': !drag?.into && dropIndex === i,
          'drop-after': !drag?.into && dropIndex === rows.length && i === rows.length - 1,
        }"
        :aria-selected="
          row.kind === 'group'
            ? focusedGroupId === row.id
            : selectedIds.has(row.id) && !focusedGroupId
        "
        :data-layer="row.kind === 'group' ? row.name : layerById.get(row.id)?.name"
        :data-layer-id="row.kind === 'layer' ? row.id : undefined"
        :data-group-id="row.kind === 'group' ? row.id : undefined"
        :data-row-id="row.id"
        :tabindex="
          (
            row.kind === 'group'
              ? focusedGroupId === row.id
              : row.id === active?.id && !focusedGroupId
          )
            ? 0
            : -1
        "
        @pointerdown="
          row.kind === 'group'
            ? onGroupPointerDown($event, row.id)
            : layerById.get(row.id) && onRowPointerDown($event, layerById.get(row.id)!)
        "
        @lostpointercapture.self="onLostCapture"
        @contextmenu="
          row.kind === 'group'
            ? openGroupContextMenu($event, row.id)
            : layerById.get(row.id) && openContextMenu($event, layerById.get(row.id)!)
        "
      >
        <button
          v-if="row.kind === 'group'"
          type="button"
          class="twist"
          :title="S.layers.toggleGroup"
          :aria-label="S.layers.toggleGroup"
          :aria-expanded="!row.collapsed"
          @pointerdown.stop
          @click="workspace.toggleGroupCollapsed(row.id)"
        >
          <Icon :name="row.collapsed ? 'chevronRight' : 'chevronDown'" :size="10" />
        </button>
        <button
          type="button"
          class="eye"
          :title="
            (row.kind === 'group' ? S.layers.toggleGroupVisibility : S.layers.toggleVisibility) +
            ' · Alt 点击独显或恢复，拖动连续显隐'
          "
          :aria-label="
            row.kind === 'group' ? S.layers.toggleGroupVisibility : S.layers.toggleVisibility
          "
          :aria-pressed="row.kind === 'group' ? row.visible : !!layerById.get(row.id)?.visible"
          @pointerdown.stop="
            eyes.begin(
              $event,
              i,
              row.kind === 'group' ? row.visible : !!layerById.get(row.id)?.visible,
            )
          "
          @pointermove="eyes.move"
          @pointerup="eyes.finish"
          @lostpointercapture="eyes.cancel"
          @keydown.esc="eyes.cancel"
          @click="
            $event.altKey
              ? soloVisibility(workspace, row.id)
              : row.kind === 'group'
                ? workspace.toggleGroupVisibility(row.id)
                : workspace.toggleVisibility(row.id)
          "
        >
          <Icon
            v-if="
              eyes.preview(i) ??
              (row.kind === 'group' ? row.visible : layerById.get(row.id)?.visible)
            "
            name="eye"
            :size="16"
          />
        </button>
        <button
          v-if="row.kind === 'layer'"
          type="button"
          class="lock"
          :class="{ on: layerById.get(row.id)?.locked }"
          :title="layerById.get(row.id)?.locked ? S.layers.unlockLayer : S.layers.lockLayer"
          :aria-label="S.layers.toggleLock"
          :aria-pressed="!!layerById.get(row.id)?.locked"
          @pointerdown.stop
          @click="workspace.toggleLayerLock(row.id)"
        >
          <Icon :name="layerById.get(row.id)?.locked ? 'lock' : 'lockOpen'" :size="14" />
        </button>
        <span v-else class="lock spacer" />
        <span class="thumb-cell" :class="{ nested: row.kind === 'layer' && row.groupId }">
          <Icon v-if="row.kind === 'group'" name="folder" :size="16" />
          <template v-else-if="tab && layerById.get(row.id)">
            <button
              type="button"
              class="thumb-btn"
              :class="{ target: row.id === active?.id && !tab.editingMaskLayerId }"
              :title="S.layers.editLayer + ' · Ctrl/⌘ 点击载入选区'"
              @pointerdown="onThumbDown($event, row.id)"
              :aria-label="S.layers.editLayer"
              :aria-pressed="row.id === active?.id && !tab.editingMaskLayerId"
              @dblclick.stop="workspace.editTextLayer(row.id)"
              @click.stop="$event.detail === 0 && workspace.selectLayer(row.id)"
            >
              <LayerThumb :document-id="tab.id" :layer="layerById.get(row.id)!" />
            </button>
            <button
              v-if="layerById.get(row.id)?.hasMask"
              type="button"
              class="thumb-btn"
              :class="{ target: tab.editingMaskLayerId === row.id }"
              :title="S.layers.editMask"
              :aria-label="S.layers.editMask"
              :aria-pressed="tab.editingMaskLayerId === row.id"
              @pointerdown.stop
              @click="workspace.focusLayerMask(row.id)"
            >
              <MaskThumb :document-id="tab.id" :layer="layerById.get(row.id)!" />
            </button>
          </template>
        </span>
        <input
          v-if="editingId === row.id"
          ref="editInput"
          v-model="editText"
          class="ps-input rename"
          type="text"
          @pointerdown.stop
          @keydown="onRenameKeydown"
          @blur="commitRename"
        />
        <span
          v-else
          class="name"
          :title="row.kind === 'group' ? row.name : layerById.get(row.id)?.name"
          @dblclick="
            row.kind === 'group'
              ? startRenameGroup(row.id, row.name)
              : layerById.get(row.id) && startRename(layerById.get(row.id)!)
          "
        >
          {{ row.kind === 'group' ? row.name : layerById.get(row.id)?.name }}
        </span>
      </li>
    </ul>

    <div class="panel-footer">
      <span class="count" v-if="tab"
        >{{ groupFocused ? '组' : '已选 ' + selectedIds.size }} / {{ tab.layers.length }} 层</span
      >
      <button
        type="button"
        class="ps-icon-btn"
        :title="S.layers.newGroup"
        :aria-label="S.layers.newGroup"
        :disabled="!tab || !canGroupCurrent(workspace)"
        @click="workspace.groupSelectedLayers()"
      >
        <Icon name="folder" :size="18" />
      </button>
      <button
        ref="newButton"
        type="button"
        class="ps-icon-btn"
        :class="{ 'drop-target': drag?.active && drag.overNew }"
        :title="S.layers.newLayer"
        :aria-label="S.layers.newLayer"
        :disabled="!tab"
        @click="workspace.createLayer()"
      >
        <Icon name="newLayer" :size="18" />
      </button>
      <button
        type="button"
        class="ps-icon-btn"
        :title="S.layers.deleteLayer"
        :aria-label="S.layers.deleteLayer"
        :disabled="!canDeleteActive"
        @click="active && workspace.deleteLayer(active.id)"
      >
        <Icon name="trash" :size="18" />
      </button>
    </div>

    <Teleport to="body">
      <PopupMenu
        v-if="ui.layerMenu"
        :items="menuItems"
        :x="ui.layerMenu.x"
        :y="ui.layerMenu.y"
        :label="ui.layerMenu.source === 'panel' ? S.layers.panelMenu : S.layers.contextMenu"
        :exclude="ui.layerMenu.source === 'panel' ? panelMenuBtn : null"
        @activate="onMenuActivate"
        @close="closeLayerMenu"
      />
    </Teleport>
  </section>
</template>

<style scoped>
.layers-panel {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  background: var(--ps-panel-bg);
}

.panel-tabs {
  display: flex;
  align-items: flex-end;
  height: var(--ps-panel-tab-h);
  padding-left: 2px;
  background: var(--ps-panel-tabstrip-bg);
  border-bottom: 1px solid var(--ps-border);
}

.panel-tab {
  display: flex;
  align-items: center;
  height: calc(var(--ps-panel-tab-h) - 2px);
  margin-bottom: -1px;
  padding: 0 12px;
  border: 1px solid var(--ps-border);
  border-bottom: none;
  border-radius: 2px 2px 0 0;
  background: var(--ps-panel-bg);
  font-weight: bold;
}

.panel-menu {
  display: flex;
  align-items: center;
  margin: 0 4px 1px auto;
  padding: 0;
  color: var(--ps-text-muted);
  border: none;
  background: transparent;
}

.panel-menu:focus-visible {
  outline: 1px solid var(--ps-highlight);
}

.layer-props {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px;
  border-bottom: 1px solid var(--ps-separator);
}

.blend {
  width: 108px;
}

.layer-list {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  background: var(--ps-layer-list-bg);
  border-bottom: 1px solid var(--ps-border);
}

.layer-row {
  position: relative;
  display: flex;
  align-items: center;
  height: var(--ps-layer-row-h);
  border-bottom: 1px solid var(--ps-layer-row-border);
  cursor: default;
}

.layer-row.selected {
  color: var(--ps-highlight-text);
  background: var(--ps-highlight);
}

.layer-row.selected.active {
  box-shadow: inset 2px 0 var(--ps-highlight-text);
}

.layer-row:focus-visible {
  outline: 1px solid var(--ps-highlight-text);
  outline-offset: -2px;
}

.layer-list.copying .layer-row {
  cursor: copy;
}
.layer-row.drop-target {
  outline: 2px solid var(--ps-highlight);
  outline-offset: -2px;
}
.layer-row.dragging {
  opacity: 0.6;
}

.layer-row.drop-before::before,
.layer-row.drop-after::after {
  position: absolute;
  right: 0;
  left: 0;
  height: 2px;
  background: var(--ps-text);
  content: '';
}

.layer-row.drop-before::before {
  top: -1px;
}

.layer-row.drop-after::after {
  bottom: -1px;
}

.layer-row.nested {
  padding-left: 10px;
}

.twist {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-left: 2px;
  padding: 0;
  color: var(--ps-text);
  border: none;
  background: transparent;
}

.lock.spacer {
  visibility: hidden;
  pointer-events: none;
}

.eye,
.lock {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: 0 3px;
  padding: 0;
  color: var(--ps-text);
  border: 1px solid var(--ps-bevel-dark);
  background: var(--ps-chrome-bg-light);
}

.eye {
  touch-action: none;
}
.lock {
  width: 18px;
  height: 18px;
  margin-right: 0;
  color: var(--ps-text-muted);
  border-color: transparent;
  background: transparent;
}

.lock.on {
  color: var(--ps-text);
}

.thumb-cell {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 36px;
  height: 100%;
  padding: 0 2px;
  border-left: 1px solid var(--ps-layer-row-border);
}

.thumb-btn {
  display: flex;
  padding: 0;
  border: none;
  background: transparent;
}

.thumb-btn.target :deep(.thumb) {
  outline: 1px solid var(--ps-highlight);
  outline-offset: -1px;
}

.name {
  flex: 1;
  overflow: hidden;
  padding: 0 6px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rename {
  flex: 1;
  min-width: 0;
  margin: 0 6px;
  color: var(--ps-text);
}

.count {
  margin-right: auto;
  align-self: center;
  color: var(--ps-text-muted);
  font-size: 11px;
}
.panel-footer {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
  padding: 3px 6px;
}

.drop-target {
  border-color: var(--ps-highlight);
  background: var(--ps-hover);
}
</style>
