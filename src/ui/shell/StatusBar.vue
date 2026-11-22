<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';

const workspace = useWorkspaceStore();
const tab = computed(() => workspace.activeSummary);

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
  </footer>
</template>

<style scoped>
.status-bar {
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
