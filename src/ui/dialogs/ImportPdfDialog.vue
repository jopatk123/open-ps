<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useUiStore } from '../../app/stores/ui';
import { S } from '../../app/strings';
import {
  DEFAULT_PDF_PPI,
  MAX_PDF_PPI,
  MIN_PDF_PPI,
  clampPdfPpi,
  pdfPageRasterSize,
} from '../../app/importDocuments';
import { formatByteSize } from '../../lib/format';
import Dialog from './Dialog.vue';

const T = S.dialogs.importPdf;
const ui = useUiStore();
const PRESETS = [72, 150, 300] as const;

const page = ref(1);
const allPages = ref(false);
const preset = ref<string>(String(DEFAULT_PDF_PPI));
const customPpi = ref(DEFAULT_PDF_PPI);

watch(
  () => ui.pdfImport,
  () => {
    page.value = 1;
    allPages.value = false;
    preset.value = String(DEFAULT_PDF_PPI);
    customPpi.value = DEFAULT_PDF_PPI;
  },
);

const pageCount = computed(() => ui.pdfImport?.pageCount ?? 1);

function clampPage(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(pageCount.value, Math.round(value)));
}

const ppi = computed(() => {
  if (preset.value === 'custom') return clampPdfPpi(customPpi.value);
  const n = Number(preset.value);
  return PRESETS.includes(n as (typeof PRESETS)[number]) ? n : DEFAULT_PDF_PPI;
});

const estimate = computed(() => {
  const session = ui.pdfImport;
  if (!session) return { width: 1, height: 1, scaled: false, memory: '' };
  const pages = allPages.value
    ? session.pages
    : [session.pages[clampPage(page.value) - 1] ?? session.pages[0]!];
  let largest = { width: 1, height: 1, scaled: false };
  let scaled = false;
  let bytes = 0;
  for (const info of pages) {
    const size = pdfPageRasterSize(info.widthPt, info.heightPt, ppi.value);
    if (size.width * size.height >= largest.width * largest.height) largest = size;
    scaled ||= size.scaled;
    bytes += size.width * size.height * 4;
  }
  const memory = formatByteSize(bytes, {
    unknown: S.dialogs.export.estimatedUnknown,
    bytes: S.dialogs.export.bytes,
  });
  return { ...largest, scaled, memory };
});

async function submit() {
  const session = ui.pdfImport;
  if (!session || session.working) return;
  page.value = clampPage(page.value);
  customPpi.value = ppi.value;
  await session.onConfirm({ page: page.value, allPages: allPages.value, ppi: ppi.value });
}
</script>

<template>
  <Dialog
    v-if="ui.pdfImport"
    stacked
    :title="T.title"
    :ok-disabled="ui.pdfImport.working"
    @ok="submit()"
    @cancel="ui.pdfImport?.onCancel()"
  >
    <div class="ps-form form">
      <p v-if="ui.pdfImport.working" class="working" role="status">
        {{ T.working(Math.floor(ui.pdfImport.progress * 100)) }}
      </p>
      <template v-else>
        <label class="ps-form-label" for="pdf-page">{{ T.page }}</label>
        <span class="ps-form-row">
          <input
            id="pdf-page"
            v-model.number="page"
            class="ps-input size"
            type="number"
            min="1"
            :max="pageCount"
            :disabled="allPages"
            @change="page = clampPage(page)"
          />
          <span>{{ T.ofPages(pageCount) }}</span>
        </span>

        <label class="ps-check all-pages" for="pdf-all">
          <input id="pdf-all" v-model="allPages" type="checkbox" />
          {{ T.allPages }}
        </label>

        <label class="ps-form-label" for="pdf-ppi">{{ T.resolution }}</label>
        <span class="ps-form-row">
          <select id="pdf-ppi" v-model="preset" class="ps-select">
            <option :value="String(PRESETS[0])">{{ T.ppi72 }}</option>
            <option :value="String(PRESETS[1])">{{ T.ppi150 }}</option>
            <option :value="String(PRESETS[2])">{{ T.ppi300 }}</option>
            <option value="custom">{{ T.ppiCustom }}</option>
          </select>
          <input
            v-if="preset === 'custom'"
            id="pdf-ppi-custom"
            v-model.number="customPpi"
            class="ps-input size"
            type="number"
            :min="MIN_PDF_PPI"
            :max="MAX_PDF_PPI"
            @change="customPpi = clampPdfPpi(customPpi)"
          />
          {{ T.ppi }}
        </span>

        <p class="note">
          {{ allPages ? T.largest : T.estimated }} {{ estimate.width }} × {{ estimate.height }}
          {{ T.pixels }}
        </p>
        <p v-if="allPages" class="note">{{ T.memory(estimate.memory) }}</p>
        <p v-if="estimate.scaled" class="note">
          {{ allPages ? T.scaledPagesNote : T.scaledNote(estimate.width, estimate.height) }}
        </p>
      </template>
    </div>
  </Dialog>
</template>

<style scoped>
.form {
  width: 360px;
}

.size {
  width: 72px;
}

.all-pages {
  grid-column: 1 / -1;
}

.note,
.working {
  grid-column: 1 / -1;
  margin: 4px 0 0;
  color: var(--ps-text-muted);
}
</style>
