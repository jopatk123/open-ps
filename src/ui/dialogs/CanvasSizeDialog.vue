<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { MAX_SIDE, validateDocumentSize } from '../../lib/limits';
import { a4PixelSize, displayPhysicalLength, lengthToPx, type LengthUnit } from '../../lib/units';
import Dialog from './Dialog.vue';
import { useSizeInput } from './useSizeInput';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.canvasSize;
const workspace = useWorkspaceStore();
const shell = useShellStore();
const doc = workspace.activeSummary!;

const unit = ref<LengthUnit>('px');
const relative = ref(false);
/** 以像素保存（可含小数）；相对模式下为增量。 */
const width = ref<number | null>(doc.width);
const height = ref<number | null>(doc.height);
const anchorX = ref<0 | 1 | 2>(1);
const anchorY = ref<0 | 1 | 2>(1);
const extend = ref<'transparent' | 'white' | 'foreground'>('transparent');
const unitLabel = computed(
  () => ({ px: T.pixels, cm: T.centimeters, mm: T.millimeters })[unit.value],
);

function targetSize(value: number | null, current: number): number {
  if (value === null) return NaN;
  return Math.round((relative.value ? current : 0) + value);
}

const nextW = computed(() => targetSize(width.value, doc.width));
const nextH = computed(() => targetSize(height.value, doc.height));
const sizeError = computed(() => validateDocumentSize(nextW.value, nextH.value));
const invalid = computed(() => sizeError.value !== null);
const errorText = computed(() => {
  if (sizeError.value === 'too-many-pixels') return T.tooManyPixels;
  if (sizeError.value && width.value !== null && height.value !== null) return T.sizeInvalid;
  return '';
});

function displaySize(value: number | null): number | string {
  if (value === null) return '';
  if (unit.value === 'px') return Math.round(value);
  return displayPhysicalLength(value, unit.value, doc.resolution);
}

function toPx(value: number | null): number | null {
  return value === null ? null : lengthToPx(value, unit.value, doc.resolution);
}

const widthInput = useSizeInput(
  () => displaySize(width.value),
  (value) => (width.value = toPx(value)),
);
const heightInput = useSizeInput(
  () => displaySize(height.value),
  (value) => (height.value = toPx(value)),
);

function resetSizeInputs() {
  widthInput.reset();
  heightInput.reset();
}

watch(unit, resetSizeInputs);

function onRelative(on: boolean) {
  resetSizeInputs();
  if (on) {
    width.value = 0;
    height.value = 0;
  } else {
    width.value = doc.width;
    height.value = doc.height;
  }
}

function applyA4() {
  resetSizeInputs();
  unit.value = 'mm';
  relative.value = false;
  const size = a4PixelSize(doc.width, doc.height, doc.resolution, false);
  width.value = size.width;
  height.value = size.height;
}

function submit() {
  if (invalid.value) return;
  if (
    workspace.applyCanvasSize({
      width: nextW.value,
      height: nextH.value,
      relative: false,
      anchorX: anchorX.value,
      anchorY: anchorY.value,
      extend: extend.value,
      foregroundHex: shell.foregroundColor,
    })
  ) {
    emit('close');
  }
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="invalid" @ok="submit" @cancel="emit('close')">
    <div class="ps-form form">
      <span class="ps-form-label">{{ T.current }}</span>
      <span>{{ S.status.dimensions(doc.width, doc.height) }}</span>

      <span class="ps-form-label">{{ T.resolution }}</span>
      <span>{{ T.resolutionValue(doc.resolution) }}</span>

      <label class="ps-form-label" for="cs-w">{{ T.width }}</label>
      <span class="ps-form-row">
        <input
          id="cs-w"
          :value="widthInput.text"
          class="ps-input size"
          type="number"
          :min="unit !== 'px' ? undefined : relative ? -MAX_SIDE : 1"
          :max="unit === 'px' ? MAX_SIDE : undefined"
          :step="unit === 'px' ? 1 : 'any'"
          @input="widthInput.input"
          @blur="widthInput.reset"
        />
        <select v-model="unit" class="ps-select unit" :aria-label="T.unit">
          <option value="px">{{ T.pixels }}</option>
          <option value="cm">{{ T.centimeters }}</option>
          <option value="mm">{{ T.millimeters }}</option>
        </select>
      </span>

      <label class="ps-form-label" for="cs-h">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="cs-h"
          :value="heightInput.text"
          class="ps-input size"
          type="number"
          :min="unit !== 'px' ? undefined : relative ? -MAX_SIDE : 1"
          :max="unit === 'px' ? MAX_SIDE : undefined"
          :step="unit === 'px' ? 1 : 'any'"
          @input="heightInput.input"
          @blur="heightInput.reset"
        />
        {{ unitLabel }}
        <span class="muted">（{{ T.sizeRange }}）</span>
      </span>

      <span class="ps-form-label">{{ T.newSize }}</span>
      <span data-testid="canvas-size-pixels">
        {{ sizeError ? '—' : S.status.dimensions(nextW, nextH) }}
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

      <span class="ps-form-label" />
      <span>
        <button type="button" class="ps-btn" :title="T.a4Hint" @click="applyA4">
          {{ T.a4 }}
        </button>
      </span>
      <p v-if="errorText" class="error" role="alert">{{ errorText }}</p>
    </div>
  </Dialog>
</template>

<style scoped>
.form {
  width: 380px;
}
.size {
  width: 80px;
}
.unit {
  width: 72px;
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
