<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { formatByteSize } from '../../lib/format';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.export;

const FORMATS = [
  { id: 'png', label: 'PNG', ext: '.png', lossy: false },
  { id: 'jpeg', label: 'JPEG', ext: '.jpg', lossy: true },
  { id: 'webp', label: 'WebP', ext: '.webp', lossy: true },
] as const;
type FormatId = (typeof FORMATS)[number]['id'];

const workspace = useWorkspaceStore();
const ui = useUiStore();
const fileName = ref(workspace.activeSummary?.name ?? S.tabs.untitled(1));
const format = ref<FormatId>('png');
const quality = ref(90);
const current = computed(() => FORMATS.find((f) => f.id === format.value) ?? FORMATS[0]);

const estimated = ref<string>(T.estimatedUnknown);
const estimating = ref(false);
const exporting = ref(false);
const previewUrl = ref<string | null>(null);
const showFallback = ref(false);
let estimateSeq = 0;
let estimateTimer: ReturnType<typeof setTimeout> | undefined;
let cached: { key: string; blob: Blob } | null = null;

function clampQuality() {
  const q = Number(quality.value);
  quality.value = Number.isFinite(q) ? Math.max(0, Math.min(100, Math.round(q))) : 90;
}

function cacheKey() {
  return `${format.value}:${current.value.lossy ? quality.value : 'lossless'}`;
}

function revokePreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = null;
}

async function encodeCurrent(): Promise<Blob> {
  const key = cacheKey();
  if (cached?.key === key) return cached.blob;
  const blob = await workspace.encodeActive({
    format: format.value,
    quality: quality.value,
  });
  cached = { key, blob };
  return blob;
}

function scheduleEstimate() {
  cached = null;
  estimating.value = true;
  estimated.value = T.estimating;
  clearTimeout(estimateTimer);
  const seq = ++estimateSeq;
  estimateTimer = setTimeout(() => {
    void (async () => {
      try {
        const blob = await encodeCurrent();
        if (seq !== estimateSeq) return;
        estimated.value = formatByteSize(blob.size);
      } catch {
        if (seq !== estimateSeq) return;
        estimated.value = T.estimatedUnknown;
      } finally {
        if (seq === estimateSeq) estimating.value = false;
      }
    })();
  }, 160);
}

watch([format, quality], scheduleEstimate, { immediate: true });

async function submit() {
  if (exporting.value) return;
  if (showFallback.value) {
    emit('close');
    return;
  }
  exporting.value = true;
  try {
    clampQuality();
    const blob = await encodeCurrent();
    const result = workspace.exportBlob(blob, fileName.value, format.value);
    if (result.fallback) {
      revokePreview();
      previewUrl.value = URL.createObjectURL(blob);
      showFallback.value = true;
    } else {
      emit('close');
    }
  } catch {
    ui.showToast(S.errors.exportFailed);
  } finally {
    exporting.value = false;
  }
}

onBeforeUnmount(() => {
  clearTimeout(estimateTimer);
  estimateSeq += 1;
  revokePreview();
});
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="exporting" @ok="submit" @cancel="emit('close')">
    <div class="ps-form export-form">
      <label class="ps-form-label" for="export-name">{{ T.fileName }}</label>
      <span class="ps-form-row">
        <input id="export-name" v-model="fileName" class="ps-input name" type="text" />
        <span class="ext">{{ current.ext }}</span>
      </span>

      <label class="ps-form-label" for="export-format">{{ T.format }}</label>
      <select id="export-format" v-model="format" class="ps-select format">
        <option v-for="f in FORMATS" :key="f.id" :value="f.id">{{ f.label }}</option>
      </select>

      <label class="ps-form-label" for="export-quality">{{ T.quality }}</label>
      <span class="ps-form-row">
        <input
          v-model.number="quality"
          type="range"
          min="0"
          max="100"
          class="slider"
          :aria-label="T.quality"
          :disabled="!current.lossy"
        />
        <input
          id="export-quality"
          v-model.number="quality"
          class="ps-input quality"
          type="number"
          min="0"
          max="100"
          :disabled="!current.lossy"
          @change="clampQuality"
        />
      </span>

      <span class="ps-form-label">{{ T.estimatedSize }}</span>
      <span>{{ estimated }}</span>
    </div>
    <p class="note">{{ T.note }}</p>
    <div v-if="showFallback && previewUrl" class="fallback">
      <p class="note">{{ T.saveAsHint }}</p>
      <img class="preview" :src="previewUrl" :alt="T.preview" />
    </div>
  </Dialog>
</template>

<style scoped>
.export-form {
  width: 340px;
}

.name {
  flex: 1;
  min-width: 0;
}

.ext {
  width: 36px;
  color: var(--ps-text-muted);
}

.format {
  width: 100px;
}

.slider {
  flex: 1;
  margin: 0;
}

.quality {
  width: 52px;
}

.note {
  width: 340px;
  margin: 12px 0 0;
  color: var(--ps-text-muted);
}

.fallback {
  width: 340px;
}

.preview {
  display: block;
  max-width: 340px;
  max-height: 180px;
  margin-top: 8px;
  background-image:
    linear-gradient(45deg, #ccc 25%, transparent 25%),
    linear-gradient(-45deg, #ccc 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #ccc 75%),
    linear-gradient(-45deg, transparent 75%, #ccc 75%);
  background-size: 16px 16px;
  background-position:
    0 0,
    0 8px,
    8px -8px,
    -8px 0;
}
</style>
