<script setup lang="ts">
import { ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.modifySelection;
const workspace = useWorkspaceStore();
const mode = ref<'expand' | 'contract'>('expand');
const amount = ref(1);

function clampAmount(v: number) {
  if (!Number.isFinite(v)) return 1;
  return Math.max(1, Math.min(100, Math.round(v)));
}

function submit() {
  amount.value = clampAmount(amount.value);
  workspace.modifySelection(mode.value, amount.value);
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <label class="ps-form-label" for="sel-mode">{{ T.mode }}</label>
      <select id="sel-mode" v-model="mode" class="ps-select">
        <option value="expand">{{ T.expand }}</option>
        <option value="contract">{{ T.contract }}</option>
      </select>
      <label class="ps-form-label" for="sel-amount">{{ T.amount }}</label>
      <span class="ps-form-row">
        <input
          id="sel-amount"
          v-model.number="amount"
          class="ps-input size"
          type="number"
          min="1"
          max="100"
          @change="amount = clampAmount(amount)"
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
