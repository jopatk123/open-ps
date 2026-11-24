<script setup lang="ts">
import { ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.feather;
const workspace = useWorkspaceStore();
const radius = ref(5);

function clampRadius(v: number) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(250, Math.round(v)));
}

function submit() {
  radius.value = clampRadius(radius.value);
  workspace.featherSelection(radius.value);
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <label class="ps-form-label" for="feather-radius">{{ T.radius }}</label>
      <span class="ps-form-row">
        <input
          id="feather-radius"
          v-model.number="radius"
          class="ps-input size"
          type="number"
          min="0"
          max="250"
          @change="radius = clampRadius(radius)"
        />
        {{ T.pixels }}
        <span class="range">（{{ T.range }}）</span>
      </span>
    </div>
  </Dialog>
</template>

<style scoped>
.form {
  width: 280px;
}

.size {
  width: 64px;
}

.range {
  color: var(--ps-text-muted);
}
</style>
