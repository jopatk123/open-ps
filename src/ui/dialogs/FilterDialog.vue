<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import {
  BRIGHTNESS,
  CONTRAST,
  GAUSSIAN_RADIUS,
  HUE,
  LIGHTNESS,
  SATURATION,
  SHARPEN_AMOUNT,
  SHARPEN_RADIUS,
  clampAmount,
  clampBrightness,
  clampContrast,
  clampGaussianRadius,
  clampHue,
  clampLightness,
  clampSaturation,
  clampSharpenRadius,
  type FilterDialogKind,
  type FilterParams,
} from '../../app/filterSession';
import Dialog from './Dialog.vue';

const PREVIEW_MS = 150;

const props = defineProps<{ kind: FilterDialogKind }>();
const emit = defineEmits<{ close: [] }>();

const ui = useUiStore();
const workspace = useWorkspaceStore();
const T = S.dialogs.filter;
const title = filterHistoryTitle(props.kind);

const radius = ref<number>(
  props.kind === 'gaussianBlur' ? GAUSSIAN_RADIUS.default : SHARPEN_RADIUS.default,
);
const amount = ref<number>(SHARPEN_AMOUNT.default);
const brightness = ref<number>(BRIGHTNESS.default);
const contrast = ref<number>(CONTRAST.default);
const hue = ref<number>(HUE.default);
const saturation = ref<number>(SATURATION.default);
const lightness = ref<number>(LIGHTNESS.default);
const colorize = ref(false);
const preview = ref(true);
const progress = ref<number | null>(null);
const submitting = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let closed = false;

const radiusMin = props.kind === 'gaussianBlur' ? GAUSSIAN_RADIUS.min : SHARPEN_RADIUS.min;
const radiusMax = props.kind === 'gaussianBlur' ? GAUSSIAN_RADIUS.max : SHARPEN_RADIUS.max;
const showRadius = props.kind === 'gaussianBlur' || props.kind === 'sharpen';

function filterHistoryTitle(kind: FilterDialogKind): string {
  if (kind === 'gaussianBlur') return S.history.gaussianBlur;
  if (kind === 'sharpen') return S.history.sharpen;
  if (kind === 'brightnessContrast') return S.history.brightnessContrast;
  return S.history.hueSaturation;
}

function params(): FilterParams {
  if (props.kind === 'gaussianBlur') {
    return { kind: 'gaussianBlur', radius: clampGaussianRadius(radius.value) };
  }
  if (props.kind === 'sharpen') {
    return {
      kind: 'sharpen',
      amount: clampAmount(amount.value),
      radius: clampSharpenRadius(radius.value),
    };
  }
  if (props.kind === 'brightnessContrast') {
    return {
      kind: 'brightnessContrast',
      brightness: clampBrightness(brightness.value),
      contrast: clampContrast(contrast.value),
    };
  }
  return {
    kind: 'hueSaturation',
    hue: clampHue(hue.value),
    saturation: clampSaturation(saturation.value),
    lightness: clampLightness(lightness.value),
    colorize: colorize.value,
  };
}

function snapRadius() {
  radius.value =
    props.kind === 'gaussianBlur'
      ? clampGaussianRadius(radius.value)
      : clampSharpenRadius(radius.value);
}

function snapAmount() {
  amount.value = clampAmount(amount.value);
}

function snapBrightness() {
  brightness.value = clampBrightness(brightness.value);
}

function snapContrast() {
  contrast.value = clampContrast(contrast.value);
}

function snapHue() {
  hue.value = clampHue(hue.value);
}

function snapSaturation() {
  saturation.value = clampSaturation(saturation.value);
}

function snapLightness() {
  lightness.value = clampLightness(lightness.value);
}

function snapAll() {
  if (showRadius) snapRadius();
  if (props.kind === 'sharpen') snapAmount();
  if (props.kind === 'brightnessContrast') {
    snapBrightness();
    snapContrast();
  }
  if (props.kind === 'hueSaturation') {
    snapHue();
    snapSaturation();
    snapLightness();
  }
}

function rangeHint(): string {
  if (props.kind === 'gaussianBlur') return T.gaussianRange;
  if (props.kind === 'sharpen') return `${T.amountRange}，${T.sharpenRadiusRange}`;
  if (props.kind === 'brightnessContrast') return `${T.brightnessRange}，${T.contrastRange}`;
  return `${T.hueRange}，${T.saturationRange}，${T.lightnessRange}`;
}

function schedulePreview() {
  clearTimeout(timer);
  if (closed || submitting.value || !preview.value) return;
  workspace.filterSession?.cancelPending();
  progress.value = null;
  timer = setTimeout(() => {
    void runPreview();
  }, PREVIEW_MS);
}

async function runPreview() {
  if (closed || submitting.value || !preview.value) return;
  progress.value = 0;
  await workspace.previewFilter(params(), (v) => {
    progress.value = v;
  });
  if (!submitting.value) progress.value = null;
}

async function submit() {
  if (closed || submitting.value) return;
  clearTimeout(timer);
  snapAll();
  submitting.value = true;
  progress.value = 0;
  const effect = params();
  const ok = await workspace.commitFilter(effect, (v) => {
    progress.value = v;
  });
  if (ok && (effect.kind === 'gaussianBlur' || effect.kind === 'sharpen')) ui.lastEffect = effect;
  if (closed) return;
  submitting.value = false;
  progress.value = null;
  if (ok) {
    closed = true;
    emit('close');
  }
}

function cancel() {
  closed = true;
  clearTimeout(timer);
  workspace.cancelFilter();
  emit('close');
}

onMounted(() => {
  if (!workspace.beginFilter()) {
    emit('close');
    return;
  }
  const last = ui.lastEffect;
  if (last && last.kind === props.kind) {
    radius.value = last.radius;
    if (last.kind === 'sharpen') amount.value = last.amount;
    if (ui.repeating) {
      void submit();
      return;
    }
  }
  schedulePreview();
});

onBeforeUnmount(() => {
  closed = true;
  clearTimeout(timer);
  if (workspace.filterSession) workspace.cancelFilter();
});

watch(
  () => workspace.filterSession,
  (session) => {
    if (!session && !closed) {
      closed = true;
      emit('close');
    }
  },
);

watch([radius, amount, brightness, contrast, hue, saturation, lightness, colorize, preview], () => {
  if (closed || submitting.value) return;
  if (!preview.value) {
    clearTimeout(timer);
    workspace.restoreFilterPreview();
    progress.value = null;
    return;
  }
  schedulePreview();
});
</script>

<template>
  <Dialog :title="title" :ok-disabled="submitting" @ok="submit" @cancel="cancel">
    <div class="ps-form form">
      <template v-if="kind === 'sharpen'">
        <label class="ps-form-label" for="filter-amount">{{ T.amount }}</label>
        <span class="ps-form-row">
          <input
            id="filter-amount"
            v-model.number="amount"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="SHARPEN_AMOUNT.min"
            :max="SHARPEN_AMOUNT.max"
            step="1"
            @change="snapAmount"
          />
          <input
            v-model.number="amount"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="SHARPEN_AMOUNT.min"
            :max="SHARPEN_AMOUNT.max"
            step="1"
            :aria-label="T.amount"
          />
          {{ T.percent }}
        </span>
      </template>

      <template v-if="showRadius">
        <label class="ps-form-label" for="filter-radius">{{ T.radius }}</label>
        <span class="ps-form-row">
          <input
            id="filter-radius"
            v-model.number="radius"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="radiusMin"
            :max="radiusMax"
            step="0.1"
            @change="snapRadius"
          />
          <input
            v-model.number="radius"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="radiusMin"
            :max="radiusMax"
            step="0.1"
            :aria-label="T.radius"
          />
          {{ T.pixels }}
        </span>
      </template>

      <template v-if="kind === 'brightnessContrast'">
        <label class="ps-form-label" for="filter-brightness">{{ T.brightness }}</label>
        <span class="ps-form-row">
          <input
            id="filter-brightness"
            v-model.number="brightness"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="BRIGHTNESS.min"
            :max="BRIGHTNESS.max"
            step="1"
            @change="snapBrightness"
          />
          <input
            v-model.number="brightness"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="BRIGHTNESS.min"
            :max="BRIGHTNESS.max"
            step="1"
            :aria-label="T.brightness"
          />
        </span>
        <label class="ps-form-label" for="filter-contrast">{{ T.contrast }}</label>
        <span class="ps-form-row">
          <input
            id="filter-contrast"
            v-model.number="contrast"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="CONTRAST.min"
            :max="CONTRAST.max"
            step="1"
            @change="snapContrast"
          />
          <input
            v-model.number="contrast"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="CONTRAST.min"
            :max="CONTRAST.max"
            step="1"
            :aria-label="T.contrast"
          />
        </span>
      </template>

      <template v-if="kind === 'hueSaturation'">
        <label class="ps-form-label" for="filter-hue">{{ T.hue }}</label>
        <span class="ps-form-row">
          <input
            id="filter-hue"
            v-model.number="hue"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="HUE.min"
            :max="HUE.max"
            step="1"
            @change="snapHue"
          />
          <input
            v-model.number="hue"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="HUE.min"
            :max="HUE.max"
            step="1"
            :aria-label="T.hue"
          />
          {{ T.degree }}
        </span>
        <label class="ps-form-label" for="filter-saturation">{{ T.saturation }}</label>
        <span class="ps-form-row">
          <input
            id="filter-saturation"
            v-model.number="saturation"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="SATURATION.min"
            :max="SATURATION.max"
            step="1"
            @change="snapSaturation"
          />
          <input
            v-model.number="saturation"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="SATURATION.min"
            :max="SATURATION.max"
            step="1"
            :aria-label="T.saturation"
          />
        </span>
        <label class="ps-form-label" for="filter-lightness">{{ T.lightness }}</label>
        <span class="ps-form-row">
          <input
            id="filter-lightness"
            v-model.number="lightness"
            class="ps-input size"
            type="number"
            :disabled="submitting"
            :min="LIGHTNESS.min"
            :max="LIGHTNESS.max"
            step="1"
            @change="snapLightness"
          />
          <input
            v-model.number="lightness"
            class="slider"
            type="range"
            :disabled="submitting"
            :min="LIGHTNESS.min"
            :max="LIGHTNESS.max"
            step="1"
            :aria-label="T.lightness"
          />
        </span>
        <span class="ps-form-label" />
        <label class="ps-check">
          <input v-model="colorize" type="checkbox" :disabled="submitting" />{{ T.colorize }}
        </label>
      </template>

      <span class="ps-form-label" />
      <label class="ps-check">
        <input v-model="preview" type="checkbox" :disabled="submitting" />{{ T.preview }}
      </label>

      <span class="ps-form-label" />
      <span class="hint">{{ rangeHint() }}</span>
    </div>
    <div v-if="progress !== null" class="status">
      <div class="bar-track" role="progressbar" :aria-valuenow="Math.round(progress * 100)">
        <div class="bar" :style="{ width: `${Math.round(progress * 100)}%` }" />
      </div>
      <span>{{ T.working }}</span>
    </div>
  </Dialog>
</template>

<style scoped>
.form {
  width: 360px;
}

.size {
  width: 64px;
}

.slider {
  width: 160px;
  margin: 0;
}

.hint {
  color: var(--ps-text-muted);
}

.status {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 10px;
  color: var(--ps-text-muted);
}

.bar-track {
  height: 8px;
  border: 1px solid var(--ps-input-border);
  background: var(--ps-chrome-bg-light);
}

.bar {
  height: 100%;
  background: var(--ps-highlight);
}
</style>
