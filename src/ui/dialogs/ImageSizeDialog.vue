<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { validateDocumentSize } from '../../lib/limits';
import {
  a4FitResolution,
  a4PixelSize,
  displayPhysicalLength,
  isValidResolution,
  lengthToPx,
  MAX_RESOLUTION,
  MIN_RESOLUTION,
  normalizeResolution,
  type LengthUnit,
} from '../../lib/units';
import Icon from '../icons/Icon.vue';
import Dialog from './Dialog.vue';
import { useSizeInput } from './useSizeInput';

type SizeUnit = LengthUnit | 'percent';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.imageSize;
const workspace = useWorkspaceStore();
const doc = workspace.activeSummary!;
const aspect = doc.width / doc.height;

const unit = ref<SizeUnit>('px');
const constrain = ref(true);
const resample = ref(true);
const method = ref<'bicubic' | 'bilinear' | 'nearest'>('bicubic');
/** 以像素保存（可含小数），切换单位时不丢精度。 */
const width = ref<number | null>(doc.width);
const height = ref<number | null>(doc.height);
const resolution = ref<number | null>(doc.resolution);
/** 分辨率输入框暂时无效时，物理单位按最近一次有效值换算。 */
const lastResolution = ref(doc.resolution);

const physical = computed(() => unit.value === 'cm' || unit.value === 'mm');
const sizeLocked = computed(() => !resample.value && !physical.value);
const aspectLocked = computed(() => constrain.value || !resample.value);
const unitLabel = computed(
  () => ({ px: T.pixels, percent: T.percent, cm: T.centimeters, mm: T.millimeters })[unit.value],
);

const pixelW = computed(() => Math.round(width.value ?? NaN));
const pixelH = computed(() => Math.round(height.value ?? NaN));
const resolutionValid = computed(() => isValidResolution(resolution.value));
const sizeError = computed(() => validateDocumentSize(pixelW.value, pixelH.value));
const invalid = computed(() => sizeError.value !== null || !resolutionValid.value);
const errorText = computed(() => {
  if (!resolutionValid.value) return T.resolutionInvalid;
  if (sizeError.value === 'too-many-pixels') return T.tooManyPixels;
  if (sizeError.value && width.value !== null && height.value !== null) return T.sizeInvalid;
  return '';
});

function displaySize(value: number | null, original: number): number | string {
  if (value === null) return '';
  if (unit.value === 'px') return Math.round(value);
  if (unit.value === 'percent') return Number(((value / original) * 100).toFixed(6));
  return displayPhysicalLength(value, unit.value, lastResolution.value);
}

function toPx(value: number, original: number): number {
  if (unit.value === 'percent') return (value / 100) * original;
  return lengthToPx(value, unit.value as LengthUnit, lastResolution.value);
}

function setResolution(value: number | null) {
  resolution.value = value;
  if (isValidResolution(value)) lastResolution.value = value;
}

/** 不重新采样时像素固定，改物理尺寸即改分辨率。 */
function resolutionForLength(value: number, pixels: number): number | null {
  const inches = lengthToPx(value, unit.value as LengthUnit, 1);
  return inches > 0 ? normalizeResolution(pixels / inches) : null;
}

function onWidth(value: number | null) {
  if (!resample.value) {
    setResolution(value === null ? null : resolutionForLength(value, doc.width));
    return;
  }
  width.value = value === null ? null : toPx(value, doc.width);
  if (constrain.value && width.value !== null) height.value = Math.max(1, width.value / aspect);
}

function onHeight(value: number | null) {
  if (!resample.value) {
    setResolution(value === null ? null : resolutionForLength(value, doc.height));
    return;
  }
  height.value = value === null ? null : toPx(value, doc.height);
  if (constrain.value && height.value !== null) width.value = Math.max(1, height.value * aspect);
}

/** 显示为厘米/毫米时保持物理尺寸，显示为像素/百分比时保持像素。 */
function onResolution(input: number | null) {
  const value = isValidResolution(input) ? normalizeResolution(input) : input;
  if (isValidResolution(value) && resample.value && physical.value) {
    const scale = value / lastResolution.value;
    if (width.value !== null) width.value *= scale;
    if (height.value !== null) height.value *= scale;
  }
  setResolution(value);
}

const widthInput = useSizeInput(() => displaySize(width.value, doc.width), onWidth);
const heightInput = useSizeInput(() => displaySize(height.value, doc.height), onHeight);
const resolutionInput = useSizeInput(() => resolution.value ?? '', onResolution);

function resetSizeInputs() {
  widthInput.reset();
  heightInput.reset();
}

watch(unit, resetSizeInputs);

function onResample() {
  if (resample.value) return;
  resetSizeInputs();
  width.value = doc.width;
  height.value = doc.height;
}

function applyA4() {
  resetSizeInputs();
  resolutionInput.reset();
  unit.value = 'mm';
  if (!resample.value) {
    setResolution(a4FitResolution(doc.width, doc.height));
    return;
  }
  setResolution(lastResolution.value);
  const size = a4PixelSize(doc.width, doc.height, lastResolution.value, constrain.value);
  width.value = size.width;
  height.value = size.height;
}

function submit() {
  if (invalid.value) return;
  if (
    workspace.applyImageSize({
      width: pixelW.value,
      height: pixelH.value,
      method: method.value,
      resolution: resolution.value!,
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
          :value="widthInput.text"
          class="ps-input size"
          type="number"
          :min="unit === 'px' ? 1 : 0"
          :step="unit === 'px' ? 1 : 'any'"
          :disabled="sizeLocked"
          @input="widthInput.input"
          @blur="widthInput.reset"
        />
        <select v-model="unit" class="ps-select unit" :aria-label="T.unit">
          <option value="px">{{ T.pixels }}</option>
          <option value="percent">{{ T.percent }}</option>
          <option value="cm">{{ T.centimeters }}</option>
          <option value="mm">{{ T.millimeters }}</option>
        </select>
      </span>

      <label class="ps-form-label" for="is-h">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="is-h"
          :value="heightInput.text"
          class="ps-input size"
          type="number"
          :min="unit === 'px' ? 1 : 0"
          :step="unit === 'px' ? 1 : 'any'"
          :disabled="sizeLocked"
          @input="heightInput.input"
          @blur="heightInput.reset"
        />
        {{ unitLabel }}
      </span>

      <label class="ps-form-label" for="is-res">{{ T.resolution }}</label>
      <span class="ps-form-row">
        <input
          id="is-res"
          :value="resolutionInput.text"
          class="ps-input size"
          type="number"
          :min="MIN_RESOLUTION"
          :max="MAX_RESOLUTION"
          step="any"
          @input="resolutionInput.input"
          @blur="resolutionInput.reset"
        />
        {{ T.ppi }}
      </span>

      <span class="ps-form-label" />
      <label class="ps-check">
        <input
          type="checkbox"
          :checked="aspectLocked"
          :disabled="!resample"
          @change="constrain = ($event.target as HTMLInputElement).checked"
        />
        <Icon name="link" :size="14" />{{ T.constrain }}
      </label>

      <span class="ps-form-label" />
      <span class="ps-form-row">
        <label class="ps-check">
          <input v-model="resample" type="checkbox" @change="onResample" />{{ T.resample }}
        </label>
        <select
          v-model="method"
          class="ps-select"
          :aria-label="T.resampleMethod"
          :disabled="!resample"
        >
          <option value="bicubic">{{ T.bicubic }}</option>
          <option value="bilinear">{{ T.bilinear }}</option>
          <option value="nearest">{{ T.nearest }}</option>
        </select>
      </span>

      <span class="ps-form-label">{{ T.pixelSize }}</span>
      <span data-testid="image-size-pixels">
        {{ sizeError ? '—' : S.status.dimensions(pixelW, pixelH) }}
      </span>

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
  width: 92px;
}
.error {
  grid-column: 1 / -1;
  margin: 0;
  color: #a33;
}
</style>
