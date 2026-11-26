<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { readClipboardPixels } from '../../app/clipboardActions';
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
const clipboardPixels = shallowRef<Awaited<ReturnType<typeof readClipboardPixels>>>(null);
const fromClipboard = computed(() => preset.value === CLIPBOARD);
const clipboardBusy = computed(() => fromClipboard.value && !clipboardPixels.value);
const clipboardRead = new AbortController();
onBeforeUnmount(() => clipboardRead.abort());

const shownWidth = computed({
  get: () => (fromClipboard.value ? (clipboardPixels.value?.width ?? '') : width.value),
  set: (value: number) => {
    width.value = value;
  },
});
const shownHeight = computed({
  get: () => (fromClipboard.value ? (clipboardPixels.value?.height ?? '') : height.value),
  set: (value: number) => {
    height.value = value;
  },
});

watch(preset, (key, previous) => {
  if (key === CLIPBOARD) {
    void applyClipboardPreset(previous);
    return;
  }
  clipboardPixels.value = null;
  const p = PRESETS.find((x) => presetKey(x) === key);
  if (p) {
    width.value = p.w;
    height.value = p.h;
  }
});

async function applyClipboardPreset(previous: string): Promise<void> {
  const pixels = await readClipboardPixels(clipboardRead.signal);
  if (clipboardRead.signal.aborted) return;
  if (pixels) clipboardPixels.value = pixels;
  else preset.value = previous;
}

function clampSide(v: number) {
  return Number.isFinite(v) ? Math.max(1, Math.min(MAX_SIDE, Math.round(v))) : 1;
}

function onSizeChange() {
  width.value = clampSide(width.value);
  height.value = clampSide(height.value);
  const match = PRESETS.find((p) => p.w === width.value && p.h === height.value);
  preset.value = match ? presetKey(match) : 'custom';
}

const tooManyPixels = computed(
  () => !fromClipboard.value && width.value * height.value > MAX_PIXELS,
);
const okDisabled = computed(() => tooManyPixels.value || clipboardBusy.value);

function submit() {
  if (fromClipboard.value) {
    const pixels = clipboardPixels.value;
    if (pixels && workspace.createDocumentFromClipboardPixels(pixels, name.value)) {
      emit('close');
    }
    return;
  }
  onSizeChange();
  if (tooManyPixels.value) return;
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
          v-model.number="shownWidth"
          class="ps-input size"
          type="number"
          min="1"
          :max="MAX_SIDE"
          :disabled="clipboardBusy"
          :readonly="fromClipboard"
          @change="onSizeChange"
        />
        {{ T.pixels }}
      </span>

      <label class="ps-form-label" for="new-height">{{ T.height }}</label>
      <span class="ps-form-row">
        <input
          id="new-height"
          v-model.number="shownHeight"
          class="ps-input size"
          type="number"
          min="1"
          :max="MAX_SIDE"
          :disabled="clipboardBusy"
          :readonly="fromClipboard"
          @change="onSizeChange"
        />
        {{ T.pixels }}
        <span class="range">（{{ T.sizeRange }}）</span>
      </span>

      <template v-if="fromClipboard">
        <p class="hint" role="status">{{ clipboardBusy ? T.clipboardLoading : T.clipboardHint }}</p>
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
