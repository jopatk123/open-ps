<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore, type EncodedExport } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { formatByteSize } from '../../lib/format';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.export;

const FORMATS = [
  { id: 'png', label: 'PNG', ext: '.png', lossy: false },
  { id: 'jpeg', label: 'JPEG', ext: '.jpg', lossy: true },
  { id: 'webp', label: 'WebP', ext: '.webp', lossy: true },
  { id: 'pdf', label: 'PDF', ext: '.pdf', lossy: true },
  { id: 'ops', label: T.opsFormat, ext: '.ops', lossy: false },
] as const;

const workspace = useWorkspaceStore();
const ui = useUiStore();
const documentId = workspace.activeSummary?.id;
const fileName = ref(workspace.activeSummary?.name ?? S.tabs.untitled(1));
const format = ref<(typeof FORMATS)[number]['id']>(ui.preferredExportFormat ?? ui.exportFormat);
ui.preferredExportFormat = null;
const quality = ref(ui.exportQuality);
const current = computed(() => FORMATS.find((f) => f.id === format.value) ?? FORMATS[0]);
const estimated = ref<string>(T.estimatedUnknown);
const exporting = ref(false);
const pendingSave = shallowRef<{ file: EncodedExport; filename: string; url: string } | null>(null);
const isLinkFallback = computed(() => {
  const fmt = pendingSave.value?.file.format;
  return fmt === 'pdf' || fmt === 'ops';
});
const fallbackLinkLabel = computed(() =>
  pendingSave.value?.file.format === 'ops' ? T.opsDownload : T.pdfDownload,
);
const fieldsDisabled = computed(() => exporting.value || pendingSave.value !== null);
let disposed = false;
let estimateSeq = 0;
let estimateTimer: ReturnType<typeof setTimeout> | undefined;
let cached: { key: string; promise: Promise<EncodedExport> } | null = null;

function clampQuality() {
  const q = Number(quality.value);
  quality.value = Number.isFinite(q) ? Math.max(0, Math.min(100, Math.round(q))) : 90;
}

async function encodeCurrent(): Promise<EncodedExport> {
  if (!documentId) throw new Error('no-document');
  const revision = workspace.exportRevision(documentId);
  if (revision === undefined) throw new Error('no-document');
  const key = `${revision}:${format.value}:${current.value.lossy ? quality.value : 'lossless'}`;
  if (cached?.key === key) return cached.promise;
  const promise = workspace
    .encodeForExport(documentId, {
      format: format.value,
      quality: quality.value,
    })
    .catch((error: unknown) => {
      if (cached?.promise === promise) cached = null;
      throw error;
    });
  cached = { key, promise };
  return promise;
}

function scheduleEstimate() {
  estimated.value = T.estimating;
  clearTimeout(estimateTimer);
  const seq = ++estimateSeq;
  estimateTimer = setTimeout(() => {
    void (async () => {
      try {
        const { blob } = await encodeCurrent();
        if (seq !== estimateSeq) return;
        estimated.value = formatByteSize(blob.size, {
          unknown: T.estimatedUnknown,
          bytes: T.bytes,
        });
      } catch {
        if (seq !== estimateSeq) return;
        estimated.value = T.estimatedUnknown;
      }
    })();
  }, 160);
}

watch([format, quality], scheduleEstimate, { immediate: true });

function confirm(file: EncodedExport) {
  if (file.format !== 'ops') {
    ui.exportFormat = file.format;
    if (current.value.lossy) ui.exportQuality = quality.value;
  }
  workspace.confirmExport(file);
}
async function submit() {
  if (exporting.value) return;
  if (pendingSave.value) {
    confirm(pendingSave.value.file);
    emit('close');
    return;
  }
  exporting.value = true;
  try {
    clampQuality();
    const name = fileName.value;
    const file = await encodeCurrent();
    if (disposed) return;
    const { filename, needsConfirmation } = workspace.downloadExport(file, name);
    if (!needsConfirmation) {
      confirm(file);
      emit('close');
    } else {
      pendingSave.value = { file, filename, url: URL.createObjectURL(file.blob) };
    }
  } catch {
    if (!disposed) ui.showToast(S.errors.exportFailed);
  } finally {
    exporting.value = false;
  }
}

onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(estimateTimer);
  estimateSeq += 1;
  if (pendingSave.value) URL.revokeObjectURL(pendingSave.value.url);
});
</script>

<template>
  <Dialog
    :title="T.title"
    :ok-disabled="exporting"
    :ok-text="pendingSave ? T.saved : S.dialogs.ok"
    @ok="submit"
    @cancel="emit('close')"
  >
    <div class="ps-form export-form">
      <label class="ps-form-label" for="export-name">{{ T.fileName }}</label>
      <span class="ps-form-row">
        <input
          id="export-name"
          v-model="fileName"
          class="ps-input name"
          type="text"
          :disabled="fieldsDisabled"
        />
        <span class="ext">{{ current.ext }}</span>
      </span>

      <label class="ps-form-label" for="export-format">{{ T.format }}</label>
      <select
        id="export-format"
        v-model="format"
        class="ps-select format"
        :disabled="fieldsDisabled || ui.closeAfterSave"
      >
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
          :disabled="fieldsDisabled || !current.lossy"
        />
        <input
          id="export-quality"
          v-model.number="quality"
          class="ps-input quality"
          type="number"
          min="0"
          max="100"
          :disabled="fieldsDisabled || !current.lossy"
          @change="clampQuality"
        />
      </span>

      <span class="ps-form-label">{{ T.estimatedSize }}</span>
      <span>{{ estimated }}</span>
    </div>
    <p class="note">{{ format === 'ops' ? T.opsNote : T.note }}</p>
    <div v-if="pendingSave" class="fallback">
      <p class="note">{{ isLinkFallback ? T.pdfSaveHint : T.saveAsHint }}</p>
      <a
        v-if="isLinkFallback"
        class="pdf-link"
        :href="pendingSave.url"
        :download="pendingSave.filename"
        rel="noopener"
        @contextmenu.stop
      >
        {{ fallbackLinkLabel }}
      </a>
      <img v-else class="preview" :src="pendingSave.url" :alt="T.preview" @contextmenu.stop />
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
  width: 40px;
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

.pdf-link {
  display: inline-block;
  margin-top: 8px;
  color: var(--ps-highlight);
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
