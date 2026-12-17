<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';

import { useShellStore } from '../../app/stores/shell';
const shell = useShellStore();
const workspace = useWorkspaceStore();
const tab = computed(() => workspace.activeSummary);

const hint = computed(() => {
  if (shell.adjustingBrush) {
    const b = shell.activeToolId === 'clone' ? shell.toolOptions.clone : shell.toolOptions.brush;
    return `${b.size} px · ${S.options.hardness} ${b.hardness}%`;
  }
  if (workspace.transformSession) return S.hints.transform;
  const selection = tab.value?.hasSelection ? workspace.activeDocument()?.selection?.bounds : null;
  const prefix = selection ? S.hints.selection(selection.width, selection.height) + ' · ' : '';
  if (shell.activeToolId === 'pen') {
    if (!workspace.toolSession) return prefix + S.options.penHint;
    const ctx = workspace.makeToolContext();
    if (ctx && !ctx.spaceDown) {
      switch (workspace.toolManager.penTool()?.action(ctx)) {
        case 'insert':
          return S.options.insertPoint;
        case 'close':
          return S.options.closePath;
        case 'anchor':
          return S.options.movePoint;
        case 'handle':
          return S.options.moveHandle;
        case 'convert':
          return S.options.convertPoint;
        case 'closed':
          return S.options.closedPath;
      }
    }
  }
  return prefix + S.hints[shell.activeToolId];
});
const zoomText = ref('');
const zoomLabel = computed(() => `${tab.value?.zoomLabel ?? 100}%`);
const reset = () => (zoomText.value = zoomLabel.value);
watch([() => tab.value?.id, zoomLabel], reset, { immediate: true });

function commit() {
  if (tab.value && zoomText.value !== zoomLabel.value) workspace.setZoomFromInput(zoomText.value);
  reset();
}

function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === 'Enter') commit();
  if (e.key === 'Escape') reset();
  if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
}
</script>

<template>
  <footer v-if="tab" class="status-bar">
    <input
      v-model="zoomText"
      class="zoom"
      type="text"
      :aria-label="S.status.zoom"
      @keydown="onKeydown"
      @blur="commit"
    />
    <span class="divider" />
    <span class="info">{{ S.status.dimensions(tab.width, tab.height) }}</span>
    <button :title="S.commands['view.zoomOut']" @click="workspace.zoomOut()">−</button>
    <button :title="S.commands['view.zoomIn']" @click="workspace.zoomIn()">+</button>
    <button @click="workspace.actualPixels()">100%</button>
    <button @click="workspace.fitToWindow()">{{ S.commands['view.fitToWindow'] }}</button>
    <span class="hint" :title="hint">{{ hint }}</span>
  </footer>
</template>

<style scoped>
.hint {
  margin-left: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ps-text-muted);
}
button {
  border: none;
  background: none;
  padding: 1px 5px;
}
button:hover {
  background: #fff6;
}
.status-bar {
  white-space: nowrap;
  display: flex;
  align-items: center;
  height: var(--ps-statusbar-h);
  padding: 0 4px;
  background: var(--ps-chrome-bg);
  border-top: 1px solid var(--ps-border);
}

.zoom {
  width: 58px;
  height: 16px;
  padding: 0 3px;
  border: 1px solid transparent;
  background: transparent;
}

.zoom:hover,
.zoom:focus {
  border-color: var(--ps-input-border);
  background: var(--ps-input-bg);
  outline: none;
}

.divider {
  width: 1px;
  height: 14px;
  margin: 0 8px 0 4px;
  background: var(--ps-separator);
  box-shadow: 1px 0 0 var(--ps-bevel-light);
}
</style>
