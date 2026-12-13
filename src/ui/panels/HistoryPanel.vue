<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
const workspace = useWorkspaceStore();
const list = ref<HTMLElement>();
const timeline = computed(
  () => workspace.activeSummary && workspace.activeDocument()?.history.timeline,
);
watch(
  timeline,
  () => list.value?.querySelector('[aria-current=true]')?.scrollIntoView?.({ block: 'nearest' }),
  { flush: 'post' },
);
function jump(index: number) {
  const state = timeline.value;
  if (!state || workspace.toolSession) return;
  const delta = index - state.cursor;
  for (let i = 0; i < Math.abs(delta); i++) {
    if (delta < 0) workspace.undo();
    else workspace.redo();
  }
}
</script>
<template>
  <div ref="list" class="history-list">
    <button
      v-for="(label, index) in timeline?.labels"
      :key="index"
      :aria-current="index === timeline?.cursor"
      :class="{ future: index > (timeline?.cursor ?? 0) }"
      :disabled="workspace.toolSession"
      @click="jump(index)"
    >
      {{ index }} · {{ label }}
    </button>
  </div>
</template>
<style scoped>
.history-list {
  overflow: auto;
  max-height: 35%;
  flex-shrink: 1;
  background: var(--ps-panel-bg);
}
button {
  display: block;
  width: 100%;
  padding: 5px 10px;
  text-align: left;
  border: 0;
  border-bottom: 1px solid var(--ps-border);
  background: none;
}
button:hover {
  background: #ffffff33;
}
.future {
  color: var(--ps-text-muted);
}
button[aria-current='true'] {
  background: var(--ps-highlight);
  color: white;
}
</style>
