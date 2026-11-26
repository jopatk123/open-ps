<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { MAX_PIXELS, MAX_SIDE } from '../../lib/limits';
import Dialog from './Dialog.vue';

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.new;
const CLIPBOARD = 'clipboard';

const PRESETS = [
  { w: 1920, h: 1080 },
  { w: 1280, h: 720 },
  { w: 1080, h: 1080 },
  { w: 800, h: 600 },
];
const presetKey = (p: { w: number; h: number }) => `${p.w}x${p.h}`;

const shell = useShellStore();
const workspace = useWorkspaceStore();
const name = ref(workspace.suggestedUntitledName);
const preset = ref(presetKey(PRESETS[0]!));
const width = ref(PRESETS[0]!.w);
const height = ref(PRESETS[0]!.h);
const background = ref<'white' | 'transparent' | 'foreground'>('white');
const clipboardSize = ref<{ width: number; height: number } | null>(null);
const clipboardBusy = ref(false);
const submitting = ref(false);
const fromClipboard = computed(() => preset.value === CLIPBOARD);
let clipboardLoad = 0;

watch(preset, (key, previous) => {
  if (key === CLIPBOARD) {
    void applyClipboardPreset(previous);
    return;
  }
  const p = PRESETS.find((x) => presetKey(x) === key);
  if (p) {
    width.value = p.w;
    height.value = p.h;
  }
});

async function applyClipboardPreset(previous: string | undefined): Promise<void> {
  const load = ++clipboardLoad;
  clipboardBusy.value = true;
  try {
    const size = await workspace.peekClipboardSize();
    if (load !== clipboardLoad) return;
    if (preset.value !== CLIPBOARD) return;
    if (!size) {
      preset.value = previous && previous !== CLIPBOARD ? previous : presetKey(PRESETS[0]!);
      return;
    }
    clipboardSize.value = size;
    width.value = size.width;
    height.value = size.height;
  } finally {
    if (load === clipboardLoad) clipboardBusy.value = false;
  }
}

function clampSide(v: number) {
  return Number.isFinite(v) ? Math.max(1, Math.min(MAX_SIDE, Math.round(v))) : 1;
}

function onSizeChange() {
  width.value = clampSide(width.value);
  height.value = clampSide(height.value);
  if (fromClipboard.value) {
    const clip = clipboardSize.value;
    if (clip && (width.value !== clip.width || height.value !== clip.height)) {
      preset.value = 'custom';
    }
    return;
  }
  const match = PRESETS.find((p) => p.w === width.value && p.h === height.value);
  preset.value = match ? presetKey(match) : 'custom';
}

const tooManyPixels = computed(() => width.value * height.value > MAX_PIXELS);
const okDisabled = computed(() => tooManyPixels.value || clipboardBusy.value || submitting.value);

async function submit() {
  onSizeChange();
  if (okDisabled.value) return;
  if (fromClipboard.value) {
    submitting.value = true;
    try {
      const created = await workspace.createDocumentFromClipboard(name.value);
      if (created) emit('close');
    } finally {
      submitting.value = false;
    }
    return;
  }
  workspace.createNewDocument({
    name: name.value,
    width: width.value,
    height: height.value,
    background: background.value,
    foregroundHex: shell.foregroundColor,
  });
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="okDisabled" @ok="submit" @cancel="emit('close')">
    <div class="ps-form new-form">
      <label class="ps-form-label" for="new-name">{{ T.name }}</label>
      <input id="new-name" v-model="name" class="ps-input" type="text" />

      <label class="ps-form-label" for="new-preset">{{ T.preset }}</label>
      <select id="new-preset" v-model="preset" class="ps-select" :disabled="clipboardBusy">
        <option value="custom">{{ T.presetCustom }}</option>
        <option :value="CLIPBOARD">{{ T.presetClipboard }}</option>
        <option v-for="p in PRESETS" :key="presetKey(p)" :value="presetKey(p)">
          {{ T.presetSize(p.w, p.h) }}
        </option>
      </select>

      <label class="ps-form-label" for="new-width">{{ T.width }}</label>
      <span class="ps-form-row">
        <input
          id="new-width"
          v-model.number="width"
          class="ps-input size"
          type="number"
          min="1"
          :max="MAX_SIDE"
          :disabled="clipboardBusy"
          @change="onSizeChange"
        />
        {{ T.pixels }}
      </span>

      <label class="ps-form-label" for="new-height">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="new-height"
          v-model.number="height"
          class="ps-input size"
          type="number"
          min="1"
          :max="MAX_SIDE"
          :disabled="clipboardBusy"
          @change="onSizeChange"
        />
        {{ T.pixels }}
        <span class="range">（{{ T.sizeRange }}）</span>
      </span>

      <template v-if="fromClipboard">
        <p class="hint">{{ T.clipboardHint }}</p>
      </template>
      <template v-else>
        <label class="ps-form-label" for="new-bg">{{ T.background }}</label>
        <select id="new-bg" v-model="background" class="ps-select">
          <option value="white">{{ T.bgWhite }}</option>
          <option value="transparent">{{ T.bgTransparent }}</option>
          <option value="foreground">{{ T.bgForeground }}</option>
        </select>
      </template>
      <p v-if="tooManyPixels" class="error">{{ T.tooManyPixels }}</p>
    </div>
  </Dialog>
</template>

<style scoped>
.new-form {
  width: 340px;
}

.size {
  width: 80px;
}

.range {
  color: var(--ps-text-muted);
}

.hint,
.error {
  grid-column: 1 / -1;
  margin: 0;
}

.hint {
  color: var(--ps-text-muted);
}

.error {
  color: #a33;
}
</style>
