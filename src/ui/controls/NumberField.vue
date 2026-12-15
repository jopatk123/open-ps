<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import Icon from '../icons/Icon.vue';
import type { IconName } from '../icons/names';

const props = withDefaults(
  defineProps<{
    mixed?: boolean;
    modelValue: number;
    min: number;
    max: number;
    label?: string;
    ariaLabel?: string;
    /** 输入时预览，Enter 和 Escape 交给外层对话框。 */
    live?: boolean;
    icon?: IconName;
    /** 显示在数字后的单位，如 `%`、` px` */
    suffix?: string;
    width?: number;
    /** 显示 ▼ 按钮，弹出滑杆 */
    slider?: boolean;
    disabled?: boolean;
  }>(),
  {
    mixed: false,
    label: '',
    ariaLabel: '',
    live: false,
    icon: undefined,
    suffix: '',
    width: 48,
    slider: false,
    disabled: false,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: number];
  'change-end': [];
}>();

const format = (v: number) => `${v}${props.suffix}`;
const display = () => (props.mixed ? '—' : format(props.modelValue));
const text = ref(display());
watch(display, (v) => (text.value = v));

const clamp = (v: number) => Math.max(props.min, Math.min(props.max, Math.round(v)));

function set(v: number) {
  const next = clamp(v);
  if (props.mixed || next !== props.modelValue) emit('update:modelValue', next);
  text.value = format(next);
}

function preview(e: Event) {
  if (!props.live) return;
  const raw = (e.target as HTMLInputElement).value;
  if (/^\d+$/.test(raw)) set(Number(raw));
}

function commit() {
  if (text.value === display()) return;
  const n = parseFloat(text.value);
  if (Number.isFinite(n)) set(n);
  else text.value = display();
}

function onBlur() {
  commit();
  emit('change-end');
}

function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return;
  const input = e.target as HTMLInputElement;
  if (!props.live && e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    input.blur();
  } else if (!props.live && e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    text.value = display();
    input.blur();
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    set(props.modelValue + (e.key === 'ArrowUp' ? step : -step));
  }
}

// CS5 "scrubby"：在标签上左右拖动调整数值，Shift 加速 10 倍。
let scrub: { x: number; value: number } | null = null;

function onScrubDown(e: PointerEvent) {
  if (props.disabled || e.button !== 0) return;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  scrub = { x: e.clientX, value: props.modelValue };
  e.preventDefault();
}

function onScrubMove(e: PointerEvent) {
  if (!scrub) return;
  const dx = e.clientX - scrub.x;
  set(scrub.value + dx * (e.shiftKey ? 10 : 1));
}

function onScrubUp() {
  if (!scrub) return;
  scrub = null;
  emit('change-end');
}

const popupOpen = ref(false);
const popupStyle = ref({});
function placePopup() {
  const rect = root.value?.getBoundingClientRect();
  if (rect)
    popupStyle.value = {
      position: 'fixed',
      top: rect.bottom + 2 + 'px',
      right: Math.max(2, Math.min(innerWidth - 160, innerWidth - rect.right)) + 'px',
    };
}
const root = ref<HTMLElement | null>(null);

function onOutsidePointer(e: PointerEvent) {
  if (root.value && !root.value.contains(e.target as Node)) closePopup();
}

function togglePopup() {
  if (popupOpen.value) closePopup();
  else {
    if (root.value?.closest('.options-bar')) {
      placePopup();
      window.addEventListener('resize', placePopup);
      document.addEventListener('scroll', placePopup, true);
    }
    popupOpen.value = true;
    document.addEventListener('pointerdown', onOutsidePointer, true);
  }
}

function closePopup() {
  window.removeEventListener('resize', placePopup);
  document.removeEventListener('scroll', placePopup, true);
  popupOpen.value = false;
  document.removeEventListener('pointerdown', onOutsidePointer, true);
}

onBeforeUnmount(closePopup);
</script>

<template>
  <span ref="root" class="number-field" :class="{ disabled }">
    <span
      v-if="label || icon"
      class="scrub-label"
      :class="{ icon: !!icon }"
      @pointerdown="onScrubDown"
      @pointermove="onScrubMove"
      @pointerup="onScrubUp"
      @pointercancel="onScrubUp"
      @lostpointercapture="onScrubUp"
    >
      <Icon v-if="icon" :name="icon" :size="14" />
      <template v-else>{{ label }}</template>
    </span>
    <input
      v-model="text"
      class="ps-input"
      type="text"
      inputmode="numeric"
      :aria-label="ariaLabel || label || undefined"
      :disabled="disabled"
      :style="{ width: `${width}px` }"
      @input="preview"
      @click="live && ($event.target as HTMLInputElement).select()"
      @focus="live && ($event.target as HTMLInputElement).select()"
      @keydown="onKeydown"
      @blur="onBlur"
    />
    <button
      v-if="slider"
      type="button"
      class="popup-btn"
      tabindex="-1"
      :disabled="disabled"
      :aria-expanded="popupOpen"
      @click="togglePopup"
    >
      <Icon name="chevronDown" :size="12" />
    </button>
    <span v-if="popupOpen" :style="popupStyle" class="popup">
      <input
        type="range"
        :min="min"
        :max="max"
        :value="modelValue"
        :aria-label="ariaLabel || label || undefined"
        :disabled="disabled"
        @change="emit('change-end')"
        @pointercancel="emit('change-end')"
        @input="set(Number(($event.target as HTMLInputElement).value))"
      />
    </span>
  </span>
</template>

<style scoped>
.number-field {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.scrub-label {
  touch-action: none;
  cursor: ew-resize;
  white-space: nowrap;
}

.scrub-label.icon {
  display: inline-flex;
  color: var(--ps-text-muted);
}

.disabled .scrub-label {
  color: var(--ps-text-disabled);
  cursor: default;
}

.ps-input {
  text-align: left;
}

.popup-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: var(--ps-control-h);
  margin-left: -4px;
  padding: 0;
  border: 1px solid var(--ps-input-border);
  border-left: none;
  background: var(--ps-button-gradient);
}

.popup {
  position: absolute;
  top: calc(100% + 2px);
  right: 0;
  z-index: 50;
  padding: 6px 8px;
  border: 1px solid var(--ps-menu-border);
  background: var(--ps-menu-bg);
  box-shadow: var(--ps-menu-shadow);
}

.popup input {
  width: 140px;
  margin: 0;
}
</style>
