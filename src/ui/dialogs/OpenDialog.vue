<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { OPEN_FILE_ACCEPT } from '../../app/importDocuments';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.open;
const workspace = useWorkspaceStore();
const dragOver = ref(false);
const picker = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const chooseButton = ref<HTMLButtonElement | null>(null);

const ACCEPT = OPEN_FILE_ACCEPT;

async function handleFiles(list: FileList | File[] | null) {
  if (!list || list.length === 0 || busy.value) return;
  busy.value = true;
  try {
    const opened = await workspace.openFiles([...list]);
    if (opened > 0) emit('close');
  } finally {
    busy.value = false;
    if (picker.value) picker.value.value = '';
    await nextTick();
    chooseButton.value?.focus();
  }
}

function onDrop(e: DragEvent) {
  dragOver.value = false;
  e.stopPropagation();
  void handleFiles(e.dataTransfer?.files ?? null);
}

function onPick(e: Event) {
  const input = e.target as HTMLInputElement;
  void handleFiles(input.files);
}
</script>

<template>
  <Dialog
    :title="T.title"
    :ok-disabled="busy"
    @ok="emit('close')"
    @cancel="emit('close')"
    @drop.prevent="onDrop"
  >
    <div class="open-form">
      <div
        class="drop-zone"
        :class="{ over: dragOver }"
        @dragenter.prevent="dragOver = true"
        @dragover.prevent="dragOver = true"
        @dragleave="dragOver = false"
      >
        <span>{{ T.dropHint }}</span>
        <button
          ref="chooseButton"
          type="button"
          class="ps-btn"
          :disabled="busy"
          @click="picker?.click()"
        >
          {{ T.chooseFiles }}
        </button>
        <input
          id="open-files"
          ref="picker"
          class="ps-sr-only"
          type="file"
          multiple
          tabindex="-1"
          aria-hidden="true"
          :accept="ACCEPT"
          :disabled="busy"
          @change="onPick"
        />
      </div>
      <p class="note">{{ T.formats }}</p>
      <p class="note">{{ T.windowDropHint }}</p>
    </div>
  </Dialog>
</template>

<style scoped>
.open-form {
  width: 360px;
}

.drop-zone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  height: 150px;
  border: 1px dashed var(--ps-border);
  background: var(--ps-chrome-bg-light);
  color: var(--ps-text-muted);
}

.drop-zone.over {
  border-color: var(--ps-highlight);
  background: var(--ps-hover);
}

.note {
  margin: 8px 0 0;
  color: var(--ps-text-muted);
}
</style>
