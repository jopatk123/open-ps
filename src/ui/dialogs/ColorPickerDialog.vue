<script setup lang="ts">
import { computed, ref } from 'vue';
import { useShellStore } from '../../app/stores/shell';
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

const emit = defineEmits<{ close: [] }>();
const T = S.dialogs.colorPicker;

const shell = useShellStore();
const currentColor = shell.foregroundColor;
const rgb = ref<RGB>(hexToRgb(currentColor));
const hsb = ref<HSB>(rgbToHsb(rgb.value));
const hexText = ref(currentColor.slice(1));

const newColor = computed(() => rgbToHex(rgb.value));
const fieldBg = computed(
  () =>
    `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), ${hueToHex(hsb.value.h)}`,
);

function applyRgb(next: RGB) {
  rgb.value = {
    r: Math.round(clamp(next.r, 0, 255)),
    g: Math.round(clamp(next.g, 0, 255)),
    b: Math.round(clamp(next.b, 0, 255)),
  };
  const nextHsb = rgbToHsb(rgb.value);
  if (nextHsb.s === 0) nextHsb.h = hsb.value.h;
  hsb.value = nextHsb;
  hexText.value = rgbToHex(rgb.value).slice(1);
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
  hexText.value = value.replace(/^#/, '');
  const parsed = normalizeHex(hexText.value);
  if (!parsed) return;
  applyRgb(hexToRgb(parsed));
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

function dragOn(e: PointerEvent, el: HTMLElement, read: (ev: PointerEvent) => void) {
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  read(e);
  const move = (ev: PointerEvent) => read(ev);
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
}

function onFieldDown(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  dragOn(e, el, (ev) => {
    const pos = fieldPos(ev, el);
    applyHsb({ ...hsb.value, s: pos.s, b: pos.b });
  });
}

function onHueDown(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  dragOn(e, el, (ev) => applyHsb({ ...hsb.value, h: hueFromBar(ev, el) }));
}

function parseChannel(raw: string, max: number): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return clamp(n, 0, max);
}

function onOk() {
  const parsed = normalizeHex(hexText.value);
  if (!parsed) return;
  shell.setForeground(parsed);
  emit('close');
}
</script>

<template>
  <Dialog :title="T.title" :ok-disabled="!normalizeHex(hexText)" @ok="onOk" @cancel="emit('close')">
    <div class="picker">
      <div
        class="field"
        :style="{ background: fieldBg }"
        role="slider"
        :aria-label="T.saturation"
        @pointerdown="onFieldDown"
      >
        <span class="field-marker" :style="{ left: `${hsb.s}%`, top: `${100 - hsb.b}%` }" />
      </div>
      <div class="hue" role="slider" :aria-label="T.hue" @pointerdown="onHueDown">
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
            @change="
              (e) => {
                const n = parseChannel((e.target as HTMLInputElement).value, 360);
                if (n !== null) applyHsb({ ...hsb, h: n % 360 });
              }
            "
          /><span>{{ T.degree }}</span>
          <span>{{ T.saturation }}</span>
          <input
            class="ps-input"
            :value="hsb.s"
            @change="
              (e) => {
                const n = parseChannel((e.target as HTMLInputElement).value, 100);
                if (n !== null) applyHsb({ ...hsb, s: n });
              }
            "
          /><span>%</span>
          <span>{{ T.brightness }}</span>
          <input
            class="ps-input"
            :value="hsb.b"
            @change="
              (e) => {
                const n = parseChannel((e.target as HTMLInputElement).value, 100);
                if (n !== null) applyHsb({ ...hsb, b: n });
              }
            "
          /><span>%</span>
          <span class="gap" />
          <span>{{ T.red }}</span>
          <input
            class="ps-input"
            :value="rgb.r"
            @change="
              (e) => {
                const n = parseChannel((e.target as HTMLInputElement).value, 255);
                if (n !== null) applyRgb({ ...rgb, r: n });
              }
            "
          /><span />
          <span>{{ T.green }}</span>
          <input
            class="ps-input"
            :value="rgb.g"
            @change="
              (e) => {
                const n = parseChannel((e.target as HTMLInputElement).value, 255);
                if (n !== null) applyRgb({ ...rgb, g: n });
              }
            "
          /><span />
          <span>{{ T.blue }}</span>
          <input
            class="ps-input"
            :value="rgb.b"
            @change="
              (e) => {
                const n = parseChannel((e.target as HTMLInputElement).value, 255);
                if (n !== null) applyRgb({ ...rgb, b: n });
              }
            "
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
