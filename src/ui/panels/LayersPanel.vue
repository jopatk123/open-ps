<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { layerMenuItems, type LayerMenuCommand } from '../../app/layerMenu';
import { useUiStore } from '../../app/stores/ui';
import {
  BLEND_MODE_GROUPS,
  useWorkspaceStore,
  type BlendMode,
  type LayerSummary,
} from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { insertSelectedAtDisplayIndex, sameLayerOrder } from '../../app/layerOrder';
import type { LayerId } from '../../lib/id';
import NumberField from '../controls/NumberField.vue';
import PopupMenu from '../controls/PopupMenu.vue';
import Icon from '../icons/Icon.vue';
import LayerThumb from './LayerThumb.vue';

const DRAG_THRESHOLD = 4;
const EDGE_SCROLL_PX = 24;
const EDGE_SCROLL_SPEED = 12;

const workspace = useWorkspaceStore();
const ui = useUiStore();
const tab = computed(() => workspace.activeSummary);
const active = computed(() => workspace.activeLayer);
/** 列表顶部为最上层 */
const rows = computed(() => (tab.value ? [...tab.value.layers].reverse() : []));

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

const menuItems = computed(() => layerMenuItems(tab.value, ui.layerMenu?.layerId ?? undefined));

// ---------- 重命名 ----------
const editingId = ref<LayerSummary['id'] | null>(null);
const editText = ref('');
const editInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null);

async function startRename(l: LayerSummary) {
  editingId.value = l.id;
  editText.value = l.name;
  await nextTick();
  const el = Array.isArray(editInput.value) ? editInput.value[0] : editInput.value;
  el?.focus();
  el?.select();
}

function commitRename() {
  if (editingId.value !== null) workspace.renameLayer(editingId.value, editText.value);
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
  /** 插入位置（显示顺序，0..rows.length） */
  insertAt: number;
  overNew: boolean;
  collapseOnClick: boolean;
}

const list = ref<HTMLElement | null>(null);
const newButton = ref<HTMLButtonElement | null>(null);
const drag = ref<DragState | null>(null);
let scrollDir = 0;
let scrollRaf = 0;

function isSelected(id: LayerSummary['id']): boolean {
  return !!tab.value?.selectedLayerIds.includes(id);
}

function stackIds(): LayerId[] {
  return tab.value?.layers.map((layer) => layer.id) ?? [];
}

function pointerInsertAt(clientY: number): number {
  const els = list.value?.querySelectorAll<HTMLElement>('.layer-row') ?? [];
  let at = els.length;
  for (let i = 0; i < els.length; i++) {
    const r = els[i]!.getBoundingClientRect();
    if (clientY < r.top + r.height / 2) {
      at = i;
      break;
    }
  }
  return at;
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
    list.value.scrollTop += scrollDir * EDGE_SCROLL_SPEED;
    d.insertAt = pointerInsertAt(d.lastY);
    scrollRaf = requestAnimationFrame(step);
  };
  scrollRaf = requestAnimationFrame(step);
}

function onRowPointerDown(e: PointerEvent, l: LayerSummary) {
  if (e.button !== 0 || drag.value || editingId.value === l.id) return;
  // 数值输入框失焦时才提交，先把输入写回原图层。
  if (l.id !== active.value?.id && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  const toggle = e.ctrlKey || e.metaKey;
  const range = e.shiftKey && !toggle;
  const already = isSelected(l.id);
  if (toggle) workspace.selectLayer(l.id, 'toggle');
  else if (range) workspace.selectLayer(l.id, 'range');
  else if (!already) workspace.selectLayer(l.id, 'exclusive');
  (e.currentTarget as HTMLElement).focus({ preventScroll: true });
  drag.value = {
    pointerId: e.pointerId,
    row: e.currentTarget as HTMLElement,
    layerId: l.id,
    startY: e.clientY,
    lastY: e.clientY,
    active: false,
    insertAt: pointerInsertAt(e.clientY),
    overNew: false,
    collapseOnClick: !toggle && !range && already,
  };
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', onDragEnd);
  window.addEventListener('keydown', onDragKey);
  window.addEventListener('blur', finishDrag);
}

function onDragKey(e: KeyboardEvent) {
  if (e.code !== 'Escape' || e.repeat || !drag.value?.active) return;
  e.preventDefault();
  cancelDrag();
}

function onDragMove(e: PointerEvent) {
  const d = drag.value;
  if (!d || d.pointerId !== e.pointerId) return;
  d.lastY = e.clientY;
  if (!d.active) {
    if (Math.abs(e.clientY - d.startY) < DRAG_THRESHOLD) return;
    d.row.setPointerCapture(d.pointerId);
    d.active = true;
    d.collapseOnClick = false;
  }
  d.insertAt = pointerInsertAt(e.clientY);
  const nb = newButton.value?.getBoundingClientRect();
  d.overNew =
    !!nb &&
    e.clientX >= nb.left &&
    e.clientX <= nb.right &&
    e.clientY >= nb.top &&
    e.clientY <= nb.bottom;
  const box = list.value?.getBoundingClientRect();
  scrollDir = 0;
  if (box) {
    if (e.clientY < box.top + EDGE_SCROLL_PX) scrollDir = -1;
    else if (e.clientY > box.bottom - EDGE_SCROLL_PX) scrollDir = 1;
  }
  if (scrollDir) startEdgeScroll();
  else stopEdgeScroll();
}

function cancelDrag() {
  const d = drag.value;
  drag.value = null;
  stopEdgeScroll();
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
  window.removeEventListener('keydown', onDragKey);
  window.removeEventListener('blur', finishDrag);
  if (d?.active && d.row.hasPointerCapture(d.pointerId)) d.row.releasePointerCapture(d.pointerId);
}

function onDragEnd(e: PointerEvent) {
  if (drag.value?.pointerId === e.pointerId) finishDrag();
}

function finishDrag() {
  const d = drag.value;
  cancelDrag();
  if (!d) return;
  if (!d.active) {
    if (d.collapseOnClick) workspace.selectLayer(d.layerId, 'exclusive');
    return;
  }
  if (!rows.value.some((row) => row.id === d.layerId)) return;
  if (d.overNew) {
    workspace.duplicateLayer(d.layerId);
    return;
  }
  workspace.dropSelectedLayers(d.insertAt);
}

function dropClass(i: number) {
  const d = drag.value;
  if (!d?.active || d.overNew) return '';
  const stack = stackIds();
  const next = insertSelectedAtDisplayIndex(stack, tab.value?.selectedLayerIds ?? [], d.insertAt);
  if (sameLayerOrder(stack, next)) return '';
  if (d.insertAt === i) return 'drop-before';
  if (d.insertAt === rows.value.length && i === rows.value.length - 1) return 'drop-after';
  return '';
}

function onListKeydown(e: KeyboardEvent) {
  if (editingId.value || (e.code !== 'ArrowUp' && e.code !== 'ArrowDown')) return;
  e.preventDefault();
  e.stopPropagation();
  const delta = e.code === 'ArrowUp' ? -1 : 1;
  const ids = rows.value.map((row) => row.id);
  const current = ids.indexOf(active.value?.id ?? '');
  if (current < 0) return;
  const next = Math.max(0, Math.min(ids.length - 1, current + delta));
  const id = ids[next];
  if (!id) return;
  workspace.selectLayer(id, e.shiftKey ? 'range' : 'exclusive');
  void nextTick(() => {
    const el = list.value?.querySelector<HTMLElement>(`[data-layer-id="${id}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  });
}

const restoreFocus = ref<HTMLElement | null>(null);
const panelMenuBtn = ref<HTMLButtonElement | null>(null);

function openContextMenu(e: MouseEvent, layer: LayerSummary) {
  e.preventDefault();
  cancelDrag();
  if (!isSelected(layer.id)) workspace.selectLayer(layer.id);
  restoreFocus.value = e.currentTarget as HTMLElement;
  ui.openLayerMenu({ source: 'context', layerId: layer.id, x: e.clientX, y: e.clientY });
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
    layerId: active.value?.id ?? null,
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
  const layerId = ui.layerMenu?.layerId;
  ui.closeLayerMenu();
  if (!layerId) {
    restoreMenuFocus();
    return;
  }
  runLayerMenu(id as LayerMenuCommand, layerId);
}

function runLayerMenu(id: LayerMenuCommand, layerId: LayerId) {
  switch (id) {
    case 'rename': {
      const layer = rows.value.find((item) => item.id === layerId);
      if (layer) void startRename(layer);
      restoreFocus.value = null;
      return;
    }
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
  }
  if (ui.isModalOpen) restoreMenuFocus();
  else void nextTick(restoreMenuFocus);
}

watch(
  () => workspace.activeDocumentId,
  () => {
    cancelDrag();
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
        :disabled="!active"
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
        :disabled="!active"
        @change-end="workspace.commitLayerOpacity()"
      />
    </div>

    <ul
      ref="list"
      class="layer-list"
      role="listbox"
      aria-multiselectable="true"
      :aria-label="S.layers.panelTitle"
      @keydown="onListKeydown"
    >
      <li
        v-for="(l, i) in rows"
        :key="l.id"
        class="layer-row"
        role="option"
        :class="[
          {
            active: l.id === active?.id,
            selected: isSelected(l.id),
            dragging: drag?.active && isSelected(l.id),
          },
          dropClass(i),
        ]"
        :aria-selected="isSelected(l.id)"
        :data-layer="l.name"
        :data-layer-id="l.id"
        tabindex="-1"
        @pointerdown="onRowPointerDown($event, l)"
        @keydown="onListKeydown"
        @lostpointercapture.self="onDragEnd"
        @contextmenu="openContextMenu($event, l)"
      >
        <button
          type="button"
          class="eye"
          :title="S.layers.toggleVisibility"
          :aria-label="S.layers.toggleVisibility"
          :aria-pressed="l.visible"
          @pointerdown.stop
          @click="workspace.toggleVisibility(l.id)"
        >
          <Icon v-if="l.visible" name="eye" :size="16" />
        </button>
        <span class="thumb-cell">
          <LayerThumb v-if="tab" :document-id="tab.id" :layer="l" />
        </span>
        <input
          v-if="editingId === l.id"
          ref="editInput"
          v-model="editText"
          class="ps-input rename"
          type="text"
          @pointerdown.stop
          @keydown="onRenameKeydown"
          @blur="commitRename"
        />
        <span v-else class="name" :title="l.name" @dblclick="startRename(l)">{{ l.name }}</span>
      </li>
    </ul>

    <div class="panel-footer">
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
        :disabled="!tab || rows.length <= 1"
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

.layer-row.selected,
.layer-row.active {
  color: var(--ps-highlight-text);
  background: var(--ps-highlight);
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

.eye {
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

.thumb-cell {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 100%;
  border-left: 1px solid var(--ps-layer-row-border);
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
