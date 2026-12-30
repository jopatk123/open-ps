<script setup lang="ts">
import { computed, ref } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore, type NewDocumentBackground } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { IS_MAC } from '../../lib/platform';
import { validateDocumentSize } from '../../lib/limits';
import {
  A4_MM,
  DEFAULT_RESOLUTION,
  displayPhysicalLength,
  isValidResolution,
  lengthToPx,
  normalizeResolution,
  type LengthUnit,
} from '../../lib/units';
import ClipboardPreview from './ClipboardPreview.vue';
import Dialog from './Dialog.vue';
import { presets, recentSettings, rememberSettings } from './newPresets';
import { useNewClipboard } from './useNewClipboard';
import { useSizeInput } from './useSizeInput';

const props = defineProps<{ quick?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.new;
const U = S.dialogs.imageSize;
const shell = useShellStore();
const workspace = useWorkspaceStore();
const name = ref(workspace.suggestedUntitledName);
const recent = props.quick ? [] : recentSettings();
const last = recent[0];
const preset = ref(last ? 'recent0' : '1920x1080');
const unit = ref<LengthUnit>(last?.unit ?? 'px');
const background = ref<NewDocumentBackground>(last?.background ?? 'white');
const resolution = ref(last?.resolution ?? DEFAULT_RESOLUTION);
const width = ref<number>(last?.width ?? presets[0][0]);
const height = ref<number>(last?.height ?? presets[0][1]);
const include = ref(true);
const { internal, pixels, busy, message, read, drop, cancel } = useNewClipboard(
  !!props.quick,
  (image) => {
    if (props.quick) {
      if (workspace.createDocumentFromClipboardPixels(image, name.value)) emit('close');
      else message.value = S.errors.clipboardCreateFailed;
      return;
    }
    preset.value = 'clipboard';
    include.value = true;
    setSize(image.width, image.height);
  },
);
const pasteHint = T.paste(IS_MAC ? '⌘V' : 'Ctrl+V');
const clipboardStatus = computed(() => {
  if (busy.value) return T.clipboardLoading;
  if (message.value) return message.value;
  if (!pixels.value || props.quick) return pasteHint;
  return T.presetSize(pixels.value.width, pixels.value.height) + ' ' + T.pixels;
});
const locked = computed(() => !!pixels.value && include.value);
const unitLabel = computed(
  () => ({ px: U.pixels, cm: U.centimeters, mm: U.millimeters })[unit.value],
);
const w = computed(() => Math.round(width.value));
const h = computed(() => Math.round(height.value));
const unavailable = computed(() => preset.value === 'clipboard' && !pixels.value);
const error = computed(() => {
  if (!isValidResolution(resolution.value)) return U.resolutionInvalid;
  const issue = validateDocumentSize(w.value, h.value);
  return issue === 'too-many-pixels' ? U.tooManyPixels : issue ? U.sizeInvalid : '';
});
function display(value: number) {
  if (!Number.isFinite(value)) return '';
  return unit.value === 'px'
    ? Math.round(value)
    : displayPhysicalLength(value, unit.value, lastValid);
}
let lastValid = resolution.value;

function custom() {
  cancel();
  preset.value = 'custom';
}
function sizeInput(field: typeof width) {
  return useSizeInput(
    () => display(field.value),
    (value) => {
      custom();
      field.value = value === null ? NaN : lengthToPx(value, unit.value, lastValid);
    },
  );
}
const widthInput = sizeInput(width);
const heightInput = sizeInput(height);
const resolutionInput = useSizeInput(
  () => (Number.isFinite(resolution.value) ? resolution.value : ''),
  (value) => {
    if (!pixels.value) custom();
    resolution.value = isValidResolution(value) ? normalizeResolution(value) : NaN;
    if (!isValidResolution(resolution.value)) return;
    if (unit.value !== 'px' && !locked.value) {
      if (pixels.value) custom();
      setSize(
        (width.value * resolution.value) / lastValid,
        (height.value * resolution.value) / lastValid,
      );
    }
    lastValid = resolution.value;
  },
);
function setSize(x: number, y: number) {
  widthInput.reset();
  heightInput.reset();
  width.value = x;
  height.value = y;
}
function changeUnit() {
  if (!pixels.value && preset.value !== 'clipboard') cancel();
  setSize(width.value, height.value);
}
function choose(key: string) {
  preset.value = key;
  if (key === 'clipboard') {
    void read();
    return;
  }
  cancel();
  const saved = recent.find((_, i) => key === 'recent' + i);
  if (saved) {
    unit.value = saved.unit;
    background.value = saved.background;
    resolution.value = lastValid = saved.resolution;
    setSize(saved.width, saved.height);
  } else if (key === 'a4') {
    resolution.value = lastValid = 300;
    unit.value = 'mm';
    setSize(lengthToPx(A4_MM.width, 'mm', 300), lengthToPx(A4_MM.height, 'mm', 300));
  } else {
    const size = presets.find(([x, y]) => key === x + 'x' + y);
    if (size) {
      unit.value = 'px';
      setSize(size[0], size[1]);
    }
  }
}
function swap() {
  custom();
  setSize(height.value, width.value);
}
function submit() {
  if (props.quick) {
    void read();
    return;
  }
  if (error.value || busy.value || unavailable.value) return;
  if (pixels.value && include.value) {
    if (!workspace.createDocumentFromClipboardPixels(pixels.value, name.value, resolution.value))
      return;
  } else {
    const settings = {
      width: width.value,
      height: height.value,
      background: background.value,
      resolution: resolution.value,
      unit: unit.value,
    };
    workspace.createNewDocument({
      width: w.value,
      height: h.value,
      background: background.value,
      resolution: resolution.value,
      name: name.value,
      foregroundHex: shell.foregroundColor,
    });
    rememberSettings(settings);
  }
  emit('close');
}
</script>

<template>
  <Dialog
    :class="{ waiting: quick && busy }"
    :title="quick ? S.commands['file.newFromClipboard'] : T.title"
    :ok-text="quick ? T.refresh : S.dialogs.ok"
    :ok-disabled="busy || (!quick && (!!error || unavailable))"
    @ok="submit"
    @cancel="emit('close')"
  >
    <div class="ps-form new-form" @dragover.prevent @drop.prevent="drop">
      <template v-if="!quick">
        <label class="ps-form-label" for="new-name">{{ T.name }}</label>
        <input id="new-name" v-model="name" class="ps-input" type="text" />
        <label class="ps-form-label" for="new-preset">{{ T.preset }}</label>
        <select
          id="new-preset"
          class="ps-select"
          :value="preset"
          @change="choose(($event.target as HTMLSelectElement).value)"
        >
          <option value="custom">{{ T.presetCustom }}</option>
          <option value="clipboard">{{ T.presetClipboard }}</option>
          <optgroup v-if="recent.length" :label="T.recent">
            <option v-for="(item, i) in recent" :key="i" :value="'recent' + i">
              {{ T.presetSize(Math.round(item.width), Math.round(item.height)) }} ·
              {{ item.resolution }} PPI
            </option>
          </optgroup>
          <optgroup :label="T.common">
            <option v-for="[x, y] in presets" :key="x + 'x' + y" :value="x + 'x' + y">
              {{ T.presetSize(x, y) }}
            </option>
            <option value="a4">{{ T.print }}</option>
          </optgroup>
        </select>
      </template>
      <section class="clip" :class="{ quick }">
        <ClipboardPreview v-if="pixels && !quick" :pixels="pixels" />
        <div class="details">
          <span role="status">{{ clipboardStatus }}</span>
          <span v-if="message">{{ pasteHint }}</span>
          <label v-if="pixels && !quick" class="ps-check"
            ><input v-model="include" type="checkbox" />{{ T.clipboardHint }}</label
          >
          <button v-if="internal && !pixels && message" class="ps-btn" @click="read(internal)">
            {{ T.internal }} ({{ internal.width }} × {{ internal.height }})
          </button>
        </div>
        <button v-if="!quick" class="ps-btn" :disabled="busy" @click="choose('clipboard')">
          {{ preset === 'clipboard' ? T.refresh : T.presetClipboard }}
        </button>
      </section>
      <template v-if="!quick">
        <label class="ps-form-label" for="new-width">{{ T.width }}</label>
        <div class="ps-form-row">
          <input
            id="new-width"
            class="ps-input size"
            type="number"
            :step="unit === 'px' ? 1 : 'any'"
            :value="widthInput.text"
            :readonly="locked"
            @input="widthInput.input"
            @blur="widthInput.reset"
          />
          <select
            id="new-unit"
            v-model="unit"
            class="ps-select"
            :aria-label="U.unit"
            @change="changeUnit"
          >
            <option value="px">{{ U.pixels }}</option>
            <option value="cm">{{ U.centimeters }}</option>
            <option value="mm">{{ U.millimeters }}</option>
          </select>
          <button class="ps-btn" :disabled="locked" @click="swap">{{ T.swap }}</button>
        </div>
        <label class="ps-form-label" for="new-height">{{ T.height }}</label>
        <div class="ps-form-row">
          <input
            id="new-height"
            class="ps-input size"
            type="number"
            :step="unit === 'px' ? 1 : 'any'"
            :value="heightInput.text"
            :readonly="locked"
            @input="heightInput.input"
            @blur="heightInput.reset"
          />
          {{ unitLabel }}
        </div>
        <label class="ps-form-label" for="new-resolution">{{ U.resolution }}</label>
        <div class="ps-form-row">
          <input
            id="new-resolution"
            class="ps-input size"
            type="number"
            step="any"
            :value="resolutionInput.text"
            @input="resolutionInput.input"
            @blur="resolutionInput.reset"
          />{{ U.ppi }}
        </div>
        <template v-if="!locked">
          <label class="ps-form-label" for="new-bg">{{ T.background }}</label>
          <select id="new-bg" v-model="background" class="ps-select" @change="custom">
            <option value="white">{{ T.bgWhite }}</option>
            <option value="transparent">{{ T.bgTransparent }}</option>
            <option value="foreground">{{ T.bgForeground }}</option>
          </select>
        </template>
        <span class="ps-form-label">{{ U.pixelSize }}</span>
        <strong role="status" :class="{ error }">{{
          error || T.presetSize(w, h) + ' ' + T.pixels
        }}</strong>
      </template>
    </div>
  </Dialog>
</template>

<style scoped>
.waiting {
  animation: show-dialog 0s 160ms backwards;
}
@keyframes show-dialog {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
.new-form {
  width: 340px;
}
.size {
  width: 96px;
}
.clip {
  grid-column: 1/-1;
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px dashed var(--ps-border);
  padding: 10px;
  background: var(--ps-chrome-bg-light);
  min-height: 52px;
}
.quick {
  min-height: 110px;
  text-align: center;
}
.details {
  flex: 1;
  display: grid;
  gap: 6px;
  justify-items: start;
}
.quick .details {
  justify-items: center;
}
.error {
  color: #a33;
}
</style>
