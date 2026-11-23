<script setup lang="ts">
import { computed, ref } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import {
  hexToRgb,
  hsbToRgb,
  hueToHex,
  normalizeHex,
  rgbToHex,
  rgbToHsb,
  type HSB,
  type RGB,
} from '../../lib/color';
import { clamp } from '../../lib/geometry';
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
const hexText = ref(currentColor.slice(1));

const newColor = computed(() => rgbToHex(rgb.value));
const fieldBg = computed(
  () =>
    `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), ${hueToHex(hsb.value.h)}`,
);

function applyRgb(next: RGB, updateHex = true) {
  rgb.value = {
    r: Math.round(clamp(next.r, 0, 255)),
    g: Math.round(clamp(next.g, 0, 255)),
    b: Math.round(clamp(next.b, 0, 255)),
  };
  const nextHsb = rgbToHsb(rgb.value);
  if (nextHsb.s === 0) nextHsb.h = hsb.value.h;
  hsb.value = nextHsb;
  if (updateHex) hexText.value = rgbToHex(rgb.value).slice(1);
}

function applyHsb(next: HSB) {
  hsb.value = {
    h: clamp(next.h, 0, 360) % 360,
    s: Math.round(clamp(next.s, 0, 100)),
    b: Math.round(clamp(next.b, 0, 100)),
  };
  rgb.value = hsbToRgb(hsb.value);
  hexText.value = rgbToHex(rgb.value).slice(1);
}

function onHexInput(value: string) {
  hexText.value = value;
  const parsed = normalizeHex(value);
  if (parsed) applyRgb(hexToRgb(parsed), false);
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
  return clamp((1 - (e.clientY - rect.top) / rect.height) * 360, 0, 359);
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

function onChannelChange(e: Event, ...[group, key]: ['hsb', keyof HSB] | ['rgb', keyof RGB]) {
  const input = e.target as HTMLInputElement;
  const n = input.value.trim() ? Number(input.value) : NaN;
  if (group === 'hsb') {
    if (Number.isFinite(n)) applyHsb({ ...hsb.value, [key]: n });
    input.value = String(Math.round(hsb.value[key]));
  } else {
    if (Number.isFinite(n)) applyRgb({ ...rgb.value, [key]: n });
    input.value = String(rgb.value[key]);
  }
}

function onOk() {
  const parsed = normalizeHex(hexText.value);
  if (!parsed) return;
  if (props.forText) workspace.applyTextColor(parsed);
  else shell.setForeground(parsed);
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="!normalizeHex(hexText)" @ok="onOk" @cancel="emit('close')">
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
        <div class="swatches">
          <span class="swatch-label">{{ T.newColor }}</span>
          <span class="swatch" :style="{ backgroundColor: newColor }" />
          <span class="swatch" :style="{ backgroundColor: currentColor }" />
          <span class="swatch-label">{{ T.currentColor }}</span>
        </div>
        <div class="values">
          <span>{{ T.hue }}</span>
          <input
            class="ps-input"
            :value="Math.round(hsb.h)"
            :aria-label="T.channels.h"
            @change="onChannelChange($event, 'hsb', 'h')"
          /><span>{{ T.degree }}</span>
          <span>{{ T.saturation }}</span>
          <input
            class="ps-input"
            :value="hsb.s"
            :aria-label="T.channels.s"
            @change="onChannelChange($event, 'hsb', 's')"
          /><span>%</span>
          <span>{{ T.brightness }}</span>
          <input
            class="ps-input"
            :value="hsb.b"
            :aria-label="T.channels.v"
            @change="onChannelChange($event, 'hsb', 'b')"
          /><span>%</span>
          <span class="gap" />
          <span>{{ T.red }}</span>
          <input
            class="ps-input"
            :value="rgb.r"
            :aria-label="T.channels.r"
            @change="onChannelChange($event, 'rgb', 'r')"
          /><span />
          <span>{{ T.green }}</span>
          <input
            class="ps-input"
            :value="rgb.g"
            :aria-label="T.channels.g"
            @change="onChannelChange($event, 'rgb', 'g')"
          /><span />
          <span>{{ T.blue }}</span>
          <input
            class="ps-input"
            :value="rgb.b"
            :aria-label="T.channels.b"
            @change="onChannelChange($event, 'rgb', 'b')"
          /><span />
        </div>
        <label class="hex">
          <span>{{ T.hex }}</span>
          <input
            class="ps-input"
            type="text"
            maxlength="7"
            spellcheck="false"
            :value="hexText"
            @input="onHexInput(($event.target as HTMLInputElement).value)"
          />
        </label>
        <p v-if="!normalizeHex(hexText)" class="error">{{ T.invalidHex }}</p>
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
.picker {
  display: flex;
  gap: 12px;
}

.field {
  position: relative;
  width: 256px;
  height: 256px;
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
  height: 256px;
  border: 1px solid var(--ps-border-strong);
  background: linear-gradient(to top, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  cursor: ns-resize;
  touch-action: none;
}

.hue-marker {
  position: absolute;
  right: -6px;
  left: -6px;
  height: 0;
  border-top: 1px solid #000;
  border-bottom: 1px solid #fff;
  pointer-events: none;
}

.side {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 150px;
}

.swatches {
  display: grid;
  grid-template-columns: 60px;
  justify-items: center;
}

.swatch {
  width: 60px;
  height: 30px;
  border: 1px solid var(--ps-border-strong);
}

.swatch + .swatch {
  border-top: none;
}

.values {
  display: grid;
  grid-template-columns: 18px 48px auto;
  gap: 4px;
  align-items: center;
}

.values .gap {
  grid-column: 1 / -1;
  height: 2px;
}

.values .ps-input {
  width: 48px;
}

.hex {
  display: flex;
  align-items: center;
  gap: 4px;
}

.hex .ps-input {
  width: 72px;
}

.error {
  margin: 0;
  color: #b00;
}
</style>
