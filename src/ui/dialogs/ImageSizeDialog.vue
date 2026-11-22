<script setup lang="ts">
import { computed, ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { MAX_PIXELS, MAX_SIDE } from '../../lib/limits';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.imageSize;
const workspace = useWorkspaceStore();
const doc = workspace.activeSummary!;
const aspect = doc.width / doc.height;

const unit = ref<'px' | 'percent'>('px');
const constrain = ref(true);
const method = ref<'bicubic' | 'bilinear' | 'nearest'>('bicubic');
const width = ref(doc.width);
const height = ref(doc.height);

const pixelW = computed(() =>
  unit.value === 'px' ? Math.round(width.value) : Math.round((width.value / 100) * doc.width),
);
const pixelH = computed(() =>
  unit.value === 'px' ? Math.round(height.value) : Math.round((height.value / 100) * doc.height),
);
const invalid = computed(() => {
  const w = pixelW.value;
  const h = pixelH.value;
  return w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS;
});
const tooManyPixels = computed(() => pixelW.value * pixelH.value > MAX_PIXELS);

function onUnitChange() {
  if (unit.value === 'percent') {
    width.value = Math.round((width.value / doc.width) * 100);
    height.value = Math.round((height.value / doc.height) * 100);
    return;
  }
  width.value = Math.round((width.value / 100) * doc.width);
  height.value = Math.round((height.value / 100) * doc.height);
}

function onWidth() {
  if (!constrain.value) return;
  if (unit.value === 'px') height.value = Math.max(1, Math.round(width.value / aspect));
  else height.value = width.value;
}

function onHeight() {
  if (!constrain.value) return;
  if (unit.value === 'px') width.value = Math.max(1, Math.round(height.value * aspect));
  else width.value = height.value;
}

function submit() {
  if (invalid.value) return;
  workspace.applyImageSize({
    width: pixelW.value,
    height: pixelH.value,
    method: method.value,
  });
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="invalid" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <label class="ps-form-label" for="is-w">{{ T.width }}</label>
      <span class="ps-form-row">
        <input
          id="is-w"
          v-model.number="width"
          class="ps-input size"
          type="number"
          min="1"
          @change="onWidth"
        />
        <select v-model="unit" class="ps-select unit" @change="onUnitChange">
          <option value="px">{{ T.pixels }}</option>
          <option value="percent">{{ T.percent }}</option>
        </select>
      </span>

      <label class="ps-form-label" for="is-h">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="is-h"
          v-model.number="height"
          class="ps-input size"
          type="number"
          min="1"
          @change="onHeight"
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
