<script setup lang="ts">
import AdjustmentIcon from '../adjustments/AdjustmentIcon.vue';
import { createAdjustment } from '../../app/adjustments';
import { names, type Kind } from '../../lib/adjustments/model';
import { defineAsyncComponent } from 'vue';
import { panelRows } from '../../app/layerOrder';
import { useLayerDrag } from './useLayerDrag';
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
import type { GroupId, LayerId } from '../../lib/id';
import NumberField from '../controls/NumberField.vue';
import PopupMenu from '../controls/PopupMenu.vue';
import Icon from '../icons/Icon.vue';
import LayerFinder from './LayerFinder.vue';
import LayerThumb from './LayerThumb.vue';
import MaskThumb from './MaskThumb.vue';

const AdjustmentPanel = defineAsyncComponent(() => import('../adjustments/AdjustmentPanel.vue'));
const adjustmentItems = Object.entries(names).map(([id, label]) => ({
  id,
  label,
  disabled: false,
  separatorBefore: id === 'vibrance' || id === 'invert',
}));
function addAdjustment(id: string) {
  ui.adjustmentMenu = null;
  ui.dockCollapsed = ui.panelsHidden = ui.adjustmentCollapsed = false;
  createAdjustment(workspace, id as Kind);
}
function editThumb(id: string) {
  if (layerById.value.get(id)?.adjustment) {
    workspace.selectLayer(id);
    ui.adjustmentCollapsed = false;
  } else workspace.editTextLayer(id);
}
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
const editingId = ref<LayerId | null>(null);
const newButton = ref<HTMLButtonElement | null>(null);
const list = ref<HTMLElement | null>(null);
const {
  drag,
  dropIndex,
  cancelDrag,
  onRowPointerDown,
  onGroupPointerDown,
  onLostCapture,
  selectedIds,
  focusedGroupId,
} = useLayerDrag(list, newButton, rows, editingId);
const groupFocused = computed(() => !!focusedGroupId.value);
const propsDisabled = computed(() => !active.value || activeLocked.value || groupFocused.value);

const opacity = computed({
  get: () => active.value?.opacity ?? 100,
  set: (v: number) => {
    if (active.value) workspace.previewLayerOpacity(active.value.id, v);
  },
});

const finding = ref(false);
const size = ref('medium');
const selectedLayers = computed(
  () => tab.value?.layers.filter((l) => selectedIds.value.has(l.id)) ?? [],
);
const mixedOpacity = computed(() =>
  selectedLayers.value.some((l) => l.opacity !== active.value?.opacity),
);
const mixedBlend = computed(() =>
  selectedLayers.value.some((l) => l.blendMode !== active.value?.blendMode),
);
const blendMode = computed({
  get: () => (mixedBlend.value ? '' : (active.value?.blendMode ?? 'normal')),
  set: (v: BlendMode | '') => {
    if (active.value && v) workspace.setLayerBlendMode(active.value.id, v);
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
  if (e.key === 'Tab') {
    e.preventDefault();
    const index = rows.value.findIndex((row) => row.id === editingId.value);
    commitRename();
    const next = rows.value[index + (e.shiftKey ? -1 : 1)];
    if (next) {
      if (next.kind === 'group') workspace.selectGroup(next.id);
      else workspace.selectLayer(next.id);
      void nextTick(() => renameRow(next.id));
    }
    return;
  }
  if (e.key === 'Enter') commitRename();
  else if (e.key === 'Escape') editingId.value = null;
}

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
    revealLayer(id);
  },
  { flush: 'post' },
);
function revealLayer(id: string) {
  void nextTick(() => {
    list.value
      ?.querySelector<HTMLElement>(`[data-row-id="${id}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  });
}
function renameRow(id: string) {
  const layer = layerById.value.get(id);
  const group = tab.value?.groups.find((g) => g.id === id);
  if (layer) void startRename(layer);
  else if (group) void startRenameGroup(id, group.name);
}

function onListKeydown(e: KeyboardEvent) {
  if (!editingId.value && e.key === 'F2') {
    e.preventDefault();
    renameRow(focusedGroupId.value ?? active.value?.id ?? '');
    return;
  }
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
    finding.value = false;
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
    <AdjustmentPanel
      v-if="active?.adjustment && !groupFocused"
      :key="active.id"
      :value="active.adjustment"
      :locked="active.locked"
    />
    <div class="panel-tabs">
      <span class="panel-tab active">{{ S.layers.panelTitle }}</span>
      <button
        type="button"
        class="find-toggle"
        :aria-pressed="finding"
        :disabled="!tab"
        :title="S.layers.findTitle"
        @click="finding = !finding"
      >
        {{ S.layers.find }}
      </button>
      <select
        v-model="size"
        class="ps-select size-select"
        :aria-label="S.layers.thumbSize"
        :title="S.layers.thumbSize"
      >
        <option value="small">{{ S.layers.smallThumb }}</option>
        <option value="medium">{{ S.layers.mediumThumb }}</option>
        <option value="large">{{ S.layers.largeThumb }}</option>
      </select>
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

    <LayerFinder v-if="finding" @close="finding = false" @reveal="revealLayer" />
    <div class="layer-props">
      <select
        v-model="blendMode"
        class="ps-select blend"
        data-document-history
        :disabled="propsDisabled"
        :aria-label="S.layers.blendMode"
      >
        <option v-if="mixedBlend" value="" disabled>{{ S.layers.mixedBlend }}</option>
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
        :mixed="mixedOpacity"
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
      :class="[size, { copying: drag?.active && drag.copy }]"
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
          locked: row.kind === 'layer' && layerById.get(row.id)?.locked,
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
            S.layers.eyeHint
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
              :title="S.layers.editLayer + S.layers.thumbHint"
              :aria-label="S.layers.editLayer"
              :aria-pressed="row.id === active?.id && !tab.editingMaskLayerId"
              @pointerdown="onThumbDown($event, row.id)"
              @dblclick.stop="editThumb(row.id)"
              @click.stop="$event.detail === 0 && workspace.selectLayer(row.id)"
            >
              <AdjustmentIcon
                v-if="layerById.get(row.id)?.adjustment"
                :value="layerById.get(row.id)!.adjustment!"
              />
              <LayerThumb v-else :document-id="tab.id" :layer="layerById.get(row.id)!" />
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
      <span v-if="tab" class="count">{{
        S.layers.count(groupFocused, selectedIds.size, tab.layers.length)
      }}</span>
      <button
        type="button"
        class="ps-icon-btn"
        :title="S.layers.menuCreateMask"
        :aria-label="S.layers.menuCreateMask"
        :disabled="!tab?.canCreateMask"
        @click="workspace.createMaskFromSelection()"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path
            fill="currentColor"
            fill-rule="evenodd"
            d="M1 3H17V15H1Z M5 9a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
          />
        </svg>
      </button>
      <button
        type="button"
        class="ps-icon-btn adjustment-add"
        :title="S.adjustments.add"
        :aria-label="S.adjustments.add"
        :disabled="!tab"
        @click="ui.adjustmentMenu = { x: $event.clientX - 120, y: $event.clientY - 200 }"
      >
        ◐
      </button>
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
        v-if="ui.adjustmentMenu"
        :items="adjustmentItems"
        :x="ui.adjustmentMenu.x"
        :y="ui.adjustmentMenu.y"
        :label="S.adjustments.add"
        @activate="addAdjustment"
        @close="ui.adjustmentMenu = null"
      />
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

.find-toggle {
  margin: 0 6px 1px auto;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ps-text);
  font-size: 11px;
  padding: 1px 4px;
}
.find-toggle:hover,
.find-toggle[aria-pressed='true'] {
  background: var(--ps-panel-bg);
  border-color: var(--ps-border);
}
.size-select {
  width: 54px;
  margin-bottom: 1px;
  font-size: 11px;
  height: 19px;
}
.small {
  --ps-layer-row-h: 27px;
}
.large {
  --ps-layer-row-h: 52px;
}
.small .adjustment-add {
  font-size: 18px;
}
.thumb-btn {
  zoom: 0.67;
}
.large .adjustment-add {
  font-size: 18px;
}
.adjustment-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 26px;
  background: #eee;
  border: 1px solid #777;
  color: #222;
  font-size: 16px;
}
.thumb-btn {
  zoom: 1.5;
}
@media (hover: hover) {
  .layer-row:not(:hover, :focus-within) .lock:not(.on) {
    opacity: 0;
  }
}
.panel-menu {
  display: flex;
  align-items: center;
  margin: 0 4px 1px 6px;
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
  cursor: grab;
}

.layer-row.locked {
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
  cursor: grabbing;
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

.adjustment-add {
  font-size: 18px;
}
.adjustment-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 26px;
  background: #eee;
  border: 1px solid #777;
  color: #222;
  font-size: 16px;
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
