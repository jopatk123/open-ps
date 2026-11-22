<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import {
  clampAmount,
  clampGaussianRadius,
  clampSharpenRadius,
  GAUSSIAN_RADIUS,
  SHARPEN_AMOUNT,
  SHARPEN_RADIUS,
  type FilterParams,
} from '../../app/filterSession';
import Dialog from './Dialog.vue';

const PREVIEW_MS = 150;

const props = defineProps<{ kind: 'gaussianBlur' | 'sharpen' }>();
const emit = defineEmits<{ close: [] }>();

const workspace = useWorkspaceStore();
const T = S.dialogs.filter;
const title = props.kind === 'gaussianBlur' ? S.history.gaussianBlur : S.history.sharpen;

const radius = ref<number>(
  props.kind === 'gaussianBlur' ? GAUSSIAN_RADIUS.default : SHARPEN_RADIUS.default,
);
const amount = ref<number>(SHARPEN_AMOUNT.default);
const preview = ref(true);
const progress = ref<number | null>(null);
const submitting = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let closed = false;

const radiusMin = props.kind === 'gaussianBlur' ? GAUSSIAN_RADIUS.min : SHARPEN_RADIUS.min;
const radiusMax = props.kind === 'gaussianBlur' ? GAUSSIAN_RADIUS.max : SHARPEN_RADIUS.max;

function params(): FilterParams {
  if (props.kind === 'gaussianBlur') {
    return { kind: 'gaussianBlur', radius: clampGaussianRadius(radius.value) };
  }
  return {
    kind: 'sharpen',
    amount: clampAmount(amount.value),
    radius: clampSharpenRadius(radius.value),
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
  snapRadius();
  if (props.kind === 'sharpen') snapAmount();
  submitting.value = true;
  progress.value = 0;
  const ok = await workspace.commitFilter(params(), (v) => {
    progress.value = v;
  });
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
  schedulePreview();
});

onBeforeUnmount(() => {
  closed = true;
  clearTimeout(timer);
  if (workspace.filterSession) workspace.cancelFilter();
});

watch([radius, amount, preview], () => {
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

      <span class="ps-form-label" />
      <label class="ps-check">
        <input v-model="preview" type="checkbox" :disabled="submitting" />{{ T.preview }}
      </label>

      <span class="ps-form-label" />
      <span class="hint">{{
        kind === 'gaussianBlur' ? T.gaussianRange : `${T.amountRange}，${T.sharpenRadiusRange}`
      }}</span>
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
