<script setup lang="ts">
import { computed, ref } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { MAX_PIXELS, MAX_SIDE } from '../../lib/limits';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.canvasSize;
const workspace = useWorkspaceStore();
const shell = useShellStore();
const doc = workspace.activeSummary!;

const relative = ref(false);
const width = ref(doc.width);
const height = ref(doc.height);
const anchorX = ref<0 | 1 | 2>(1);
const anchorY = ref<0 | 1 | 2>(1);
const extend = ref<'transparent' | 'white' | 'foreground'>('transparent');

function clampSide(v: number) {
  return Number.isFinite(v) ? Math.max(-MAX_SIDE, Math.min(MAX_SIDE, Math.round(v))) : 0;
}

const nextW = computed(() => (relative.value ? doc.width + width.value : width.value));
const nextH = computed(() => (relative.value ? doc.height + height.value : height.value));
const invalid = computed(() => {
  const w = nextW.value;
  const h = nextH.value;
  return w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS;
});
const tooManyPixels = computed(() => nextW.value * nextH.value > MAX_PIXELS);

function onRelative(on: boolean) {
  if (on) {
    width.value = 0;
    height.value = 0;
  } else {
    width.value = doc.width;
    height.value = doc.height;
  }
}

function submit() {
  width.value = clampSide(width.value);
  height.value = clampSide(height.value);
  if (invalid.value) return;
  workspace.applyCanvasSize({
    width: width.value,
    height: height.value,
    relative: relative.value,
    anchorX: anchorX.value,
    anchorY: anchorY.value,
    extend: extend.value,
    foregroundHex: shell.foregroundColor,
  });
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="invalid" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <span class="ps-form-label">{{ T.current }}</span>
      <span>{{ S.status.dimensions(doc.width, doc.height) }}</span>

      <label class="ps-form-label" for="cs-w">{{ T.width }}</label>
      <span class="ps-form-row">
        <input
          id="cs-w"
          v-model.number="width"
          class="ps-input size"
          type="number"
          :min="relative ? -MAX_SIDE : 1"
          :max="MAX_SIDE"
        />
        {{ T.pixels }}
      </span>

      <label class="ps-form-label" for="cs-h">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="cs-h"
          v-model.number="height"
          class="ps-input size"
          type="number"
          :min="relative ? -MAX_SIDE : 1"
          :max="MAX_SIDE"
        />
        {{ T.pixels }}
        <span class="muted">（{{ T.sizeRange }}）</span>
      </span>

      <span class="ps-form-label" />
      <label class="ps-check">
        <input
          v-model="relative"
          type="checkbox"
          @change="onRelative(($event.target as HTMLInputElement).checked)"
        />{{ T.relative }}
      </label>

      <span class="ps-form-label">{{ T.anchor }}</span>
      <div class="anchor" role="radiogroup" :aria-label="T.anchor">
        <button
          v-for="cell in 9"
          :key="cell"
          type="button"
          class="cell"
          :aria-pressed="anchorX === (cell - 1) % 3 && anchorY === Math.floor((cell - 1) / 3)"
          @click="
            anchorX = ((cell - 1) % 3) as 0 | 1 | 2;
            anchorY = Math.floor((cell - 1) / 3) as 0 | 1 | 2;
          "
        />
      </div>

      <label class="ps-form-label" for="cs-ext">{{ T.extend }}</label>
      <select id="cs-ext" v-model="extend" class="ps-select">
        <option value="transparent">{{ T.transparent }}</option>
        <option value="white">{{ T.white }}</option>
        <option value="foreground">{{ T.foreground }}</option>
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
.muted {
  color: var(--ps-text-muted);
}
.anchor {
  display: grid;
  grid-template-columns: repeat(3, 18px);
  gap: 1px;
  width: fit-content;
  padding: 2px;
  border: 1px solid var(--ps-border);
  background: var(--ps-border);
}
.cell {
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  background: var(--ps-dialog-bg);
}
.cell[aria-pressed='true'] {
  background: var(--ps-sel);
}
.error {
  grid-column: 1 / -1;
  margin: 0;
  color: #a33;
}
</style>
