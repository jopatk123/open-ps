<script setup lang="ts">
import { usePreferences } from './preferences';
import { placeImage } from './placeImage';
import Welcome from '../ui/shell/Welcome.vue';
import { ref, onBeforeUnmount, onMounted, watch } from 'vue';
import { useAppContext } from './commands/context';
import { COMMANDS } from './commands/registry';
import { createKeyDownHandler, createKeyUpHandler, isEditableTarget } from './keyboard';
import { useShellStore } from './stores/shell';
import { useUiStore } from './stores/ui';
import { useContentAwareFillStore } from './stores/contentAwareFill';
import {
  disableDraftAutosave,
  enableDraftAutosave,
  flushDrafts,
  promptRestoreDrafts,
} from './drafts';
import { useWorkspaceStore } from './stores/workspace';
import type { ToolId } from './toolDefs';
import { IS_MAC } from '../lib/platform';
import CanvasHost from '../ui/canvas/CanvasHost.vue';
import ContentAwareFillProgress from '../ui/dialogs/ContentAwareFillProgress.vue';
import DialogHost from '../ui/dialogs/DialogHost.vue';
import DocumentTabs from '../ui/shell/DocumentTabs.vue';
import MenuBar from '../ui/shell/MenuBar.vue';
import OptionsBar from '../ui/shell/OptionsBar.vue';
import PanelDock from '../ui/shell/PanelDock.vue';
import StatusBar from '../ui/shell/StatusBar.vue';
import Toast from '../ui/shell/Toast.vue';
import Toolbar from '../ui/shell/Toolbar.vue';

import CanvasMenu from '../ui/canvas/CanvasMenu.vue';
const menu = ref<InstanceType<typeof CanvasMenu>>();
const shell = useShellStore();
const ui = useUiStore();
usePreferences();
const workspace = useWorkspaceStore();
const caf = useContentAwareFillStore();
const { ctx, runCommand } = useAppContext();

const keyDeps = {
  commands: COMMANDS,
  isMac: IS_MAC,
  getContext: () => ctx.value,
  isBlocked: () => ui.isModalOpen || ui.isMenuOpen,
  runCommand,
  setTool: (id: ToolId) => shell.setTool(id),
  resetForeground: () => shell.resetForeground(),
  setSpaceDown: (down: boolean) => shell.setSpaceDown(down),
  setAltDown: (down: boolean) => shell.setAltDown(down),
  handleToolKey: (e: KeyboardEvent) => {
    if (e.code === 'CapsLock' && workspace.activeDocument()) {
      if (!e.repeat) shell.precise = !shell.precise;
      return true;
    }
    if (e.code === 'KeyQ' && !e.shiftKey && workspace.activeDocument()?.selection) {
      if (!e.repeat) workspace.toggleSelectionMask();
      return true;
    }
    return workspace.handleToolKey(e);
  },
};
const dispatchKeydown = createKeyDownHandler(keyDeps);
function updateModifiers(e: KeyboardEvent) {
  shell.shiftDown = e.shiftKey;
  shell.primaryDown = e.ctrlKey || e.metaKey;
}
function onKeydown(e: KeyboardEvent) {
  updateModifiers(e);
  if (
    e.key === '?' &&
    !e.isComposing &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    !keyDeps.isBlocked() &&
    !isEditableTarget(e.target)
  ) {
    e.preventDefault();
    ui.openDialog('shortcuts');
    return;
  }
  if (e.code === 'Tab' && workspace.textEditor) return;
  if (e.code === 'Escape' && !e.isComposing && !keyDeps.isBlocked() && caf.job) {
    if (keyDeps.handleToolKey(e)) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    caf.cancel();
    return;
  }
  dispatchKeydown(e);
}
const dispatchKeyup = createKeyUpHandler(keyDeps);
function onKeyup(e: KeyboardEvent) {
  updateModifiers(e);
  dispatchKeyup(e);
}

function onPaste(e: ClipboardEvent) {
  if (e.defaultPrevented || keyDeps.isBlocked() || isEditableTarget(e.target)) return;
  e.preventDefault();
  void workspace.pasteFromEvent(e);
}

const dragging = ref(false);
function preventNav(e: DragEvent) {
  e.preventDefault();
  dragging.value = !ui.isModalOpen && !!e.dataTransfer?.types.includes('Files');
}
function clearDrop() {
  dragging.value = false;
}
function leaveDrop(e: DragEvent) {
  if (!e.relatedTarget) clearDrop();
}

const onDrop = (e: DragEvent) => {
  clearDrop();
  e.preventDefault();
  if (ui.isModalOpen) return;
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length === 0) return;
  const file = files[0];
  const canvas = e.target instanceof Element ? e.target.closest('.canvas-host') : null;
  const viewport = workspace.activeView()?.viewport;
  if (
    canvas &&
    viewport &&
    file?.type.startsWith('image/') &&
    files.length === 1 &&
    !e.shiftKey &&
    !workspace.toolSession
  ) {
    const bounds = canvas.getBoundingClientRect();
    const point = viewport.toDoc({ x: e.clientX - bounds.left, y: e.clientY - bounds.top });
    const tab = workspace.activeSummary!;
    if (point.x >= 0 && point.x < tab.width && point.y >= 0 && point.y < tab.height) {
      void placeImage(workspace, file, point);
      return;
    }
  }
  void workspace.openFiles(files);
};

const onBeforeUnload = (e: BeforeUnloadEvent) => {
  workspace.commitLayerOrigin();
  void flushDrafts(workspace);
  if (!workspace.hasDirtyDocuments) return;
  e.preventDefault();
  e.returnValue = '';
};

const onVisibility = () => {
  if (document.visibilityState !== 'hidden') return;
  workspace.commitLayerOrigin();
  void flushDrafts(workspace);
};

const onBlur = () => {
  shell.setSpaceDown(false);
  shell.setAltDown(false);
  shell.shiftDown = false;
  shell.primaryDown = false;
};

const onPointerDownCapture = (e: PointerEvent) => {
  if (e.button !== 0 || !workspace.textEditor) return;
  const target = e.target;
  if (!(target instanceof Element)) return;
  if (target.closest('.canvas-host, .options-bar, [role="dialog"], [data-keep-text-session]'))
    return;
  workspace.commitToolSession();
};

watch(
  () => shell.activeToolId,
  (id) => {
    ui.setCharacterPanelOpen(id === 'text');
    workspace.syncTool();
    workspace.refreshCursor();
  },
);
watch(
  () => shell.spaceDown,
  (down) => {
    if (!down) workspace.releaseHand();
    else workspace.refreshCursor();
  },
);
watch(
  () => [
    shell.altDown,
    shell.adjustingBrush,
    shell.shiftDown,
    shell.primaryDown,
    shell.precise,
    shell.toolOptions.marquee.mode,
    shell.toolOptions.lasso.mode,
    shell.toolOptions.magicWand.mode,
    workspace.viewEpoch,
  ],
  () => workspace.refreshCursor(),
);

onMounted(() => {
  enableDraftAutosave();
  void promptRestoreDrafts(workspace);
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('keyup', onKeyup);
  window.addEventListener('paste', onPaste);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pointerdown', onPointerDownCapture, true);
  window.addEventListener('dragleave', leaveDrop);
  window.addEventListener('dragend', clearDrop);
  window.addEventListener('dragover', preventNav);
  window.addEventListener('drop', onDrop);
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('visibilitychange', onVisibility);
});

onBeforeUnmount(() => {
  caf.cancel();
  disableDraftAutosave();
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('keyup', onKeyup);
  window.removeEventListener('paste', onPaste);
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('pointerdown', onPointerDownCapture, true);
  window.removeEventListener('dragleave', leaveDrop);
  window.removeEventListener('dragend', clearDrop);
  window.removeEventListener('dragover', preventNav);
  window.removeEventListener('drop', onDrop);
  window.removeEventListener('beforeunload', onBeforeUnload);
  document.removeEventListener('visibilitychange', onVisibility);
});
</script>

<template>
  <div
    :style="{
      '--ps-dock-w': ui.dockCollapsed
        ? '22px'
        : 'min(' + ui.dockWidth + 'px, max(246px, 100vw - 300px))',
      '--ps-font-size': Math.round(ui.scale * 0.12) + 'px',
    }"
    class="app-shell"
    :class="{ 'panels-hidden': ui.panelsHidden }"
  >
    <MenuBar class="area-menu" />
    <OptionsBar class="area-options" />
    <Toolbar class="area-tools" />
    <main class="area-doc" :class="{ dragging }">
      <DocumentTabs />
      <CanvasHost @contextmenu="menu?.open($event)" /><CanvasMenu ref="menu" /><Welcome
        v-if="!workspace.activeSummary"
        @contextmenu="menu?.open($event)"
      />
      <StatusBar />
    </main>
    <PanelDock class="area-dock" />
    <ContentAwareFillProgress />
    <DialogHost />
    <Toast />
  </div>
</template>

<style scoped>
.app-shell {
  font-size: var(--ps-font-size);
  display: grid;
  grid-template-areas:
    'menu menu menu'
    'options options options'
    'tools doc dock';
  grid-template-rows: var(--ps-menubar-h) var(--ps-optionsbar-h) minmax(0, 1fr);
  grid-template-columns: var(--ps-toolbar-w) minmax(0, 1fr) var(--ps-dock-w);
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.area-menu {
  grid-area: menu;
  z-index: 10;
}

.area-options {
  grid-area: options;
}

.area-tools {
  grid-area: tools;
}

.dragging::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  border: 3px dashed #205ea6;
  background: #488ee922;
}
.area-doc {
  position: relative;
  display: flex;
  flex-direction: column;
  grid-area: doc;
  min-width: 0;
  min-height: 0;
  background: var(--ps-pasteboard);
}

.area-dock {
  grid-area: dock;
}

.app-shell.panels-hidden {
  grid-template-areas:
    'menu'
    'doc';
  grid-template-rows: var(--ps-menubar-h) minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
}

.app-shell.panels-hidden :deep(.area-options),
.app-shell.panels-hidden :deep(.area-tools),
.app-shell.panels-hidden :deep(.area-dock) {
  display: none;
}
</style>
