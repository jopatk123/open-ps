<script setup lang="ts">
import { computed, ref } from 'vue';
import { PALETTE_SIZE, useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import {
  hexToRgb,
  hsbToRgb,
  hueToHex,
  parsePickerColor,
  rgbToHex,
  rgbToHsb,
  type HSB,
  type RGB,
} from '../../lib/color';
import { clamp } from '../../lib/geometry';
import PickerSampler from './PickerSampler.vue';
import PickerPalette from './PickerPalette.vue';
import NumberField from '../controls/NumberField.vue';
import Icon from '../icons/Icon.vue';
import Dialog from './Dialog.vue';

const props = defineProps<{ forText?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.colorPicker;

const shell = useShellStore();
const workspace = useWorkspaceStore();
const text =
  props.forText && !workspace.textEditor && workspace.activeDocument()?.activeLayer?.text;
const currentColor = text ? rgbToHex(text.color) : shell.foregroundColor;
const rgb = ref<RGB>(hexToRgb(currentColor));
const hsb = ref<HSB>(rgbToHsb(rgb.value));
const hexText = ref(currentColor.slice(1).toUpperCase());
const newColor = computed(() => rgbToHex(rgb.value));
const parsed = computed(() => parsePickerColor(hexText.value));
const copyStatus = ref('');
const favorite = computed(() => shell.favoriteColors.includes(newColor.value));
const full = computed(() => !favorite.value && shell.favoriteColors.length >= PALETTE_SIZE);
const channels = [
  { key: 'h', label: T.hue, max: 360, unit: '°', name: T.channels.h },
  { key: 's', label: T.saturation, max: 100, unit: '%', name: T.channels.s },
  { key: 'b', label: T.brightness, max: 100, unit: '%', name: T.channels.v },
] as const;
const rgbChannels = [
  { key: 'r', label: T.red, name: T.channels.r },
  { key: 'g', label: T.green, name: T.channels.g },
  { key: 'b', label: T.blue, name: T.channels.b },
] as const;

const fieldBg = computed(
  () =>
    `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), ${hueToHex(hsb.value.h)}`,
);

function syncHex() {
  hexText.value = newColor.value.slice(1).toUpperCase();
  copyStatus.value = '';
}

function applyRgb(next: RGB, updateHex = true) {
  rgb.value = {
    r: Math.round(clamp(next.r, 0, 255)),
    g: Math.round(clamp(next.g, 0, 255)),
    b: Math.round(clamp(next.b, 0, 255)),
  };
  const nextHsb = rgbToHsb(rgb.value);
  if (nextHsb.s === 0) nextHsb.h = hsb.value.h;
  hsb.value = nextHsb;
  if (updateHex) syncHex();
}

function applyHsb(next: HSB) {
  hsb.value = {
    h: clamp(next.h, 0, 360),
    s: clamp(next.s, 0, 100),
    b: clamp(next.b, 0, 100),
  };
  rgb.value = hsbToRgb(hsb.value);
  syncHex();
}

function choose(hex: string) {
  applyRgb(hexToRgb(hex));
}

function onHexInput(value: string) {
  // 输入第 3 位时只预览，保留继续输入第 4–6 位的机会。
  copyStatus.value = '';
  hexText.value = value;
  if (parsed.value) applyRgb(hexToRgb(parsed.value), false);
}

function pasteColor(event: ClipboardEvent) {
  const hex = parsePickerColor(event.clipboardData?.getData('text/plain') ?? '');
  if (!hex) return;
  event.preventDefault();
  choose(hex);
}

async function copyColor() {
  const hex = newColor.value;
  try {
    await navigator.clipboard.writeText(hex.toUpperCase());
    if (hex === newColor.value) copyStatus.value = T.copied;
  } catch {
    copyStatus.value = T.copyFailed;
  }
}

function fieldPos(e: PointerEvent, el: HTMLElement): { s: number; b: number } {
  const rect = el.getBoundingClientRect();
  return {
    s: clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100),
    b: clamp((1 - (e.clientY - rect.top) / rect.height) * 100, 0, 100),
  };
}

function hueFromBar(e: PointerEvent, el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  return clamp((1 - (e.clientY - rect.top) / rect.height) * 360, 0, 360);
}

function updateColorFromPointer(e: PointerEvent, area: 'hue' | 'field') {
  const el = e.currentTarget as HTMLElement;
  if (area === 'hue') {
    applyHsb({ ...hsb.value, h: hueFromBar(e, el) });
  } else {
    applyHsb({ ...hsb.value, ...fieldPos(e, el) });
  }
}

function onColorPointerDown(e: PointerEvent, area: 'hue' | 'field') {
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  updateColorFromPointer(e, area);
}

function onColorPointerTrack(e: PointerEvent, area: 'hue' | 'field') {
  if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
    updateColorFromPointer(e, area);
  }
}

function onOk() {
  const hex = parsed.value;
  if (!hex) return;
  if (props.forText) workspace.applyTextColor(hex);
  else shell.setForeground(hex);
  shell.rememberColor(hex);
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="!parsed" @ok="onOk" @cancel="emit('close')">
    <template #backdrop><PickerSampler @sample="applyRgb" /></template>
    <template #aside>
      <button
        type="button"
        class="ps-btn"
        :disabled="!parsed || full"
        @click="shell.toggleFavorite(newColor)"
      >
        {{ favorite ? T.removeFavorite : full ? T.full : T.addFavorite }}
      </button>
      <div v-if="workspace.activeDocumentId" class="hint">
        <Icon name="eyedropper" :size="16" />{{ T.sample }}
      </div>
    </template>
    <div class="picker">
      <div
        class="field"
        :style="{ background: fieldBg }"
        @pointerdown="onColorPointerDown($event, 'field')"
        @pointermove="onColorPointerTrack($event, 'field')"
        @pointerup="onColorPointerTrack($event, 'field')"
      >
        <span class="field-marker" :style="{ left: `${hsb.s}%`, top: `${100 - hsb.b}%` }" />
      </div>
      <div
        class="hue"
        @pointerdown="onColorPointerDown($event, 'hue')"
        @pointermove="onColorPointerTrack($event, 'hue')"
        @pointerup="onColorPointerTrack($event, 'hue')"
      >
        <span class="hue-marker" :style="{ bottom: `${(hsb.h / 360) * 100}%` }" />
      </div>
      <div class="side">
        <div class="hex">
          <label
            ><span>{{ T.hex }}</span>
            <input
              class="ps-input"
              type="text"
              spellcheck="false"
              :value="hexText"
              :aria-invalid="!parsed"
              @input="onHexInput(($event.target as HTMLInputElement).value)"
              @paste="pasteColor"
              @click="($event.target as HTMLInputElement).select()"
              @focus="($event.target as HTMLInputElement).select()"
              @blur="parsed && syncHex()"
          /></label>
          <button type="button" class="ps-btn" :disabled="!parsed" @click="copyColor">
            {{ T.copy }}
          </button>
        </div>
        <div
          role="status"
          class="status"
          :class="{ error: !parsed || copyStatus === T.copyFailed }"
        >
          {{ parsed ? copyStatus : T.invalidHex }}
        </div>
        <div class="swatches">
          <span>{{ T.newColor }}</span>
          <span class="swatch" :style="{ backgroundColor: newColor }" />
          <button
            type="button"
            class="swatch"
            :title="T.restore"
            :aria-label="T.restore"
            :style="{ backgroundColor: currentColor }"
            @click="choose(currentColor)"
          />
          <span>{{ T.currentColor }}</span>
        </div>
        <div class="values">
          <div class="column">
            <div v-for="c in channels" :key="c.key">
              <NumberField
                live
                :label="c.label"
                :aria-label="c.name"
                :model-value="Math.round(hsb[c.key])"
                :min="0"
                :max="c.max"
                :width="42"
                @update:model-value="applyHsb({ ...hsb, [c.key]: $event })"
              />
              {{ c.unit }}
            </div>
          </div>
          <div class="column">
            <NumberField
              v-for="c in rgbChannels"
              :key="c.key"
              live
              :label="c.label"
              :aria-label="c.name"
              :model-value="rgb[c.key]"
              :min="0"
              :max="255"
              :width="42"
              @update:model-value="applyRgb({ ...rgb, [c.key]: $event })"
            />
          </div>
        </div>
      </div>
    </div>
    <PickerPalette :color="newColor" @choose="choose" />
  </Dialog>
</template>

<style scoped>
.picker {
  --size: min(300px, calc(100vw - 350px), calc(100vh - 160px));
  display: flex;
  gap: 12px;
}

.field {
  position: relative;
  width: var(--size);
  height: var(--size);
  border: 1px solid var(--ps-border-strong);
  cursor: crosshair;
  touch-action: none;
}

.field-marker {
  position: absolute;
  width: 11px;
  height: 11px;
  margin: -6px 0 0 -6px;
  border: 1px solid #fff;
  border-radius: 50%;
  box-shadow: 0 0 0 1px #000;
  pointer-events: none;
}

.hue {
  position: relative;
  width: 20px;
  height: var(--size);
  border: 1px solid var(--ps-border-strong);
  background: linear-gradient(to top, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  cursor: ns-resize;
  touch-action: none;
}

.hue-marker {
  position: absolute;
  inset-inline: 0;
  pointer-events: none;
}
.hue-marker::before,
.hue-marker::after {
  position: absolute;
  top: -5px;
  content: '';
  border: 5px solid transparent;
}
.hue-marker::before {
  right: 100%;
  border-left: 7px solid var(--ps-text);
}
.hue-marker::after {
  left: 100%;
  border-right: 7px solid var(--ps-text);
}
.side {
  display: flex;
  flex-direction: column;
  width: 158px;
}
.swatches {
  order: -2;
  flex: 1;
  display: grid;
  grid-template-columns: 80px auto;
  grid-template-rows: 1fr 1fr;
  column-gap: 10px;
  align-items: center;
  padding: 2px 0 14px;
}
.swatch {
  grid-column: 1;
  align-self: stretch;
  border: 1px solid var(--ps-border-strong);
}
span.swatch {
  grid-row: 1;
  border-bottom: 0;
}
button.swatch {
  grid-row: 2;
  cursor: pointer;
}
button.swatch:hover {
  outline: 1px solid var(--ps-focus-ring);
}
.values {
  order: -1;
  display: flex;
  justify-content: space-between;
  border-block: 1px solid var(--ps-bevel-dark);
  padding-block: 12px;
  margin-bottom: 12px;
}
.column {
  display: grid;
  gap: 6px;
}
.column :deep(.scrub-label) {
  width: 17px;
}
.hex,
.hex label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.hex {
  justify-content: space-between;
}
.hex .ps-input {
  width: 82px;
  text-transform: uppercase;
}
.hex .ps-input[aria-invalid='true'] {
  border-color: #b00;
  outline-color: #b00;
}
.hex .ps-btn {
  min-width: 52px;
  padding: 0 6px;
}
.status {
  height: 18px;
  padding-top: 3px;
  font-size: var(--ps-font-size-small);
  white-space: nowrap;
}
.error {
  color: #a00;
}
.hint {
  margin-top: 12px;
  line-height: 1.6;
  color: var(--ps-text-muted);
  text-align: center;
}
.hint svg {
  margin: 0 auto 4px;
}
</style>
