<script setup lang="ts">
import { S } from '../../app/strings';
import { computed, onMounted, ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
const workspace = useWorkspaceStore();
const input = ref<HTMLInputElement | null>(null);
const query = ref('');
const kind = ref('all');
const matches = computed(() => {
  const q = query.value.trim().toLowerCase();
  return (workspace.activeSummary?.layers ?? [])
    .filter((l) => {
      if (!l.name.toLowerCase().includes(q)) return false;
      switch (kind.value) {
        case 'text':
          return l.isText;
        case 'pixel':
          return !l.isText;
        case 'mask':
          return l.hasMask;
        case 'locked':
          return l.locked;
        default:
          return true;
      }
    })
    .reverse();
});
const index = computed(() => matches.value.findIndex((l) => l.id === workspace.activeLayer?.id));
function jump(step: number) {
  const doc = workspace.activeSummary;
  const count = matches.value.length;
  if (!doc || !count) return;
  const start = index.value < 0 && step < 0 ? 0 : index.value;
  const layer = matches.value[(start + step + count) % count]!;
  const group = doc.groups.find((g) => g.memberIds.includes(layer.id));
  if (group && doc.collapsedGroupIds.includes(group.id)) workspace.toggleGroupCollapsed(group.id);
  workspace.selectLayer(layer.id);
  emit('reveal', layer.id);
}
const emit = defineEmits<{ close: []; reveal: [id: string] }>();
onMounted(() => input.value?.focus());
</script>
<template>
  <div class="finder" @keydown.esc.stop.prevent="emit('close')">
    <input
      ref="input"
      v-model="query"
      class="ps-input"
      type="search"
      :placeholder="S.layers.findTitle"
      :aria-label="S.layers.findName"
      @keydown.enter.stop.prevent="!$event.isComposing && jump($event.shiftKey ? -1 : 1)"
    />
    <select v-model="kind" class="ps-select" :aria-label="S.layers.findKind">
      <option value="all">{{ S.layers.allKinds }}</option>
      <option value="text">{{ S.layers.textKind }}</option>
      <option value="pixel">{{ S.layers.pixelKind }}</option>
      <option value="mask">{{ S.layers.maskKind }}</option>
      <option value="locked">{{ S.layers.lockedKind }}</option>
    </select>
    <span aria-live="polite">{{ index + 1 }}/{{ matches.length }}</span>
    <button
      type="button"
      :disabled="!matches.length"
      :title="S.layers.previousMatch"
      @click="jump(-1)"
    >
      ↑
    </button>
    <button type="button" :disabled="!matches.length" :title="S.layers.nextMatch" @click="jump(1)">
      ↓
    </button>
  </div>
</template>
<style scoped>
.finder {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 4px 6px 0;
  font-size: 11px;
}
input {
  flex: 1;
  min-width: 0;
}
select {
  width: 56px;
}
button {
  padding: 0 3px;
  border: 1px solid var(--ps-border);
  background: var(--ps-chrome-gradient);
  color: inherit;
}
button:disabled {
  opacity: 0.5;
}
</style>
