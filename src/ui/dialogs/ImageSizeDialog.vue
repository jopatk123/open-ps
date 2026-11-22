<script setup lang="ts">
import { computed, ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { MAX_PIXELS, validateDocumentSize } from '../../lib/limits';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.imageSize;
const workspace = useWorkspaceStore();
const doc = workspace.activeSummary!;
const aspect = doc.width / doc.height;

const unit = ref<'px' | 'percent'>('px');
const constrain = ref(true);
const method = ref<'bicubic' | 'bilinear' | 'nearest'>('bicubic');
const width = ref<number | null>(doc.width);
const height = ref<number | null>(doc.height);

const pixelW = computed(() => Math.round(width.value ?? NaN));
const pixelH = computed(() => Math.round(height.value ?? NaN));
const invalid = computed(() => validateDocumentSize(pixelW.value, pixelH.value) !== null);
const tooManyPixels = computed(() => pixelW.value * pixelH.value > MAX_PIXELS);

function displaySize(value: number | null, original: number): number | string {
  if (value === null) return '';
  if (unit.value === 'px') return Math.round(value);
  return Number(((value / original) * 100).toFixed(6));
}

function inputSize(event: Event, original: number): number | null {
  const value = (event.target as HTMLInputElement).valueAsNumber;
  if (!Number.isFinite(value)) return null;
  return unit.value === 'px' ? value : (value / 100) * original;
}

function onWidth(event: Event) {
  width.value = inputSize(event, doc.width);
  if (constrain.value && width.value !== null) height.value = Math.max(1, width.value / aspect);
}

function onHeight(event: Event) {
  height.value = inputSize(event, doc.height);
  if (constrain.value && height.value !== null) width.value = Math.max(1, height.value * aspect);
}

function submit() {
  if (invalid.value) return;
  if (
    workspace.applyImageSize({
      width: pixelW.value,
      height: pixelH.value,
      method: method.value,
    })
  ) {
    emit('close');
  }
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="invalid" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <label class="ps-form-label" for="is-w">{{ T.width }}</label>
      <span class="ps-form-row">
        <input
          id="is-w"
          :value="displaySize(width, doc.width)"
          class="ps-input size"
          type="number"
          :min="unit === 'px' ? 1 : 0"
          :step="unit === 'px' ? 1 : 'any'"
          @input="onWidth"
        />
        <select v-model="unit" class="ps-select unit">
          <option value="px">{{ T.pixels }}</option>
          <option value="percent">{{ T.percent }}</option>
        </select>
      </span>

      <label class="ps-form-label" for="is-h">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="is-h"
          :value="displaySize(height, doc.height)"
          class="ps-input size"
          type="number"
          :min="unit === 'px' ? 1 : 0"
          :step="unit === 'px' ? 1 : 'any'"
          @input="onHeight"
        />
        <label class="ps-check">
          <input v-model="constrain" type="checkbox" />{{ T.constrain }}
        </label>
      </span>

      <label class="ps-form-label" for="is-rs">{{ T.resample }}</label>
      <select id="is-rs" v-model="method" class="ps-select">
        <option value="bicubic">{{ T.bicubic }}</option>
        <option value="bilinear">{{ T.bilinear }}</option>
        <option value="nearest">{{ T.nearest }}</option>
      </select>
      <p v-if="tooManyPixels" class="error">{{ T.tooManyPixels }}</p>
    </div>
  </Dialog>
</template>

<style scoped>
.form {
  width: 360px;
}
.size {
  width: 80px;
}
.unit {
  width: 92px;
}
.error {
  grid-column: 1 / -1;
  margin: 0;
  color: #a33;
}
</style>
