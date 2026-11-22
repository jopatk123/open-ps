<script setup lang="ts">
import { computed, ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.duplicateTo;
const workspace = useWorkspaceStore();
const layer = workspace.activeLayer;
const name = ref((layer?.name ?? '') + S.layers.copySuffix);
const targetId = ref<string>('new');

const targets = computed(() => [
  { id: 'new', label: T.newDocument },
  ...workspace.summaries.map((t) => ({
    id: t.id,
    label: t.id === workspace.activeDocumentId ? T.current(t.name) : t.name,
  })),
]);

function submit() {
  const dest = targetId.value === 'new' ? 'new' : targetId.value;
  workspace.duplicateLayerTo({ name: name.value, targetId: dest });
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <label class="ps-form-label" for="dup-name">{{ T.name }}</label>
      <input id="dup-name" v-model="name" class="ps-input" type="text" />
      <label class="ps-form-label" for="dup-doc">{{ T.document }}</label>
      <select id="dup-doc" v-model="targetId" class="ps-select">
        <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.label }}</option>
      </select>
    </div>
  </Dialog>
</template>

<style scoped>
.form {
  width: 320px;
}
</style>
