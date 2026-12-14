<script setup lang="ts">
import { dynamics } from '../../app/brushPreferences';
import { BLEND_MODE_GROUPS } from '../../app/stores/workspace';
import { defaultBrush, type BrushOptions, loadTip, paintSample } from '../../app/brushPreview';
import { watchEffect, computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { S } from '../../app/strings';
import NumberField from '../controls/NumberField.vue';
const props = defineProps<{ x: number; y: number }>();
const emit = defineEmits<{ close: [] }>();
const shell = useShellStore();
const brush = computed(() =>
  shell.activeToolId === 'clone' ? shell.toolOptions.clone : shell.activeBrush,
);
const root = ref<HTMLElement>();
const extended = computed(() => shell.activeToolId !== 'clone');
const b = computed(() => shell.activeBrush);
const sample = ref<HTMLCanvasElement>();
const tipFile = ref<HTMLInputElement>();
const error = ref('');
const presets: [string, Partial<BrushOptions>][] = [
  [S.brushPanel.hard, {}],
  [S.brushPanel.soft, { hardness: 0 }],
  [S.brushPanel.pencil, { pencil: true, size: 1, smoothing: 0 }],
  [S.brushPanel.spray, { airbrush: true, flow: 8, hardness: 0 }],
  [S.brushPanel.chalk, { texture: 75, scatter: 22, roundness: 65, angle: 32 }],
];
function applyPreset(settings: Partial<BrushOptions>) {
  const { opacity, maskMode } = b.value;
  const size = b.value.pencil && b.value.size === 1 ? 20 : b.value.size;
  Object.assign(b.value, defaultBrush(), { size, opacity, maskMode, tip: undefined }, settings);
  error.value = '';
}
async function importTip() {
  const file = tipFile.value?.files?.[0];
  if (!file) return;
  const target = b.value;
  try {
    target.tip = await loadTip(file);
    if (target.size === 1) target.size = 20;
    target.pencil = false;
    error.value = '';
  } catch {
    error.value = S.brushPanel.invalid;
  }
  if (tipFile.value) tipFile.value.value = '';
}
watchEffect(() => {
  if (sample.value) paintSample(sample.value, b.value);
});
const left = Math.max(4, Math.min(props.x, window.innerWidth - 316));
const top = Math.max(4, Math.min(props.y, window.innerHeight - (extended.value ? 565 : 120)));
function outside(e: PointerEvent) {
  if (!root.value?.contains(e.target as Node)) emit('close');
}
onMounted(() => {
  root.value?.focus({ preventScroll: true });
  document.addEventListener('pointerdown', outside, true);
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true));
</script>
<template>
  <div
    ref="root"
    tabindex="-1"
    class="brush-popup"
    :style="{ left: left + 'px', top: top + 'px' }"
    @keydown.esc.stop="emit('close')"
    @focusout="
      $event.relatedTarget && !root?.contains($event.relatedTarget as Node) && emit('close')
    "
  >
    <template v-if="extended">
      <div class="presets">
        <button
          v-for="[name, settings] in presets"
          :key="name"
          type="button"
          @click="applyPreset(settings)"
        >
          {{ name }}
        </button>
      </div>
      <canvas
        ref="sample"
        width="280"
        height="60"
        :aria-label="S.brushPanel.preview"
        :title="S.brushPanel.previewHint"
      />
    </template>
    <div v-for="key in ['size', 'hardness', 'opacity'] as const" :key="key" class="row">
      <NumberField
        v-model="brush[key]"
        :label="S.options[key]"
        :min="key === 'hardness' ? 0 : 1"
        :max="key === 'size' ? 1000 : 100"
        :suffix="key === 'size' ? ' px' : '%'"
      />
      <input
        v-model.number="brush[key]"
        type="range"
        :aria-label="S.options[key]"
        :min="key === 'hardness' ? 0 : 1"
        :max="key === 'size' ? 1000 : 100"
      />
    </div>
    <template v-if="extended">
      <div v-for="[key, label, min, max] in dynamics" :key="key" class="row">
        <NumberField
          v-model="b[key]"
          :label="label"
          :min="min"
          :max="max"
          :suffix="key === 'angle' ? '°' : '%'"
          :disabled="key === 'minSize' && !b.pressureSize"
        />
        <input
          v-model.number="b[key]"
          type="range"
          :aria-label="label"
          :min="min"
          :max="max"
          :disabled="key === 'minSize' && !b.pressureSize"
        />
      </div>
      <div class="checks">
        <label
          ><input v-model="b.pressureSize" type="checkbox" />{{ S.brushPanel.pressureSize }}</label
        >
        <label
          ><input v-model="b.pressureFlow" type="checkbox" />{{ S.brushPanel.pressureFlow }}</label
        >
        <label><input v-model="b.airbrush" type="checkbox" />{{ S.brushPanel.spray }}</label>
      </div>
      <div class="checks">
        <label
          ><input v-model="shell.separateEraser" type="checkbox" />{{
            S.brushPanel.independent
          }}</label
        >
        <label v-if="shell.activeToolId === 'brush'"
          >{{ S.brushPanel.mode }}
          <select v-model="b.mode" class="ps-select" :aria-label="S.brushPanel.blend">
            <option v-for="mode in BLEND_MODE_GROUPS.flat()" :key="mode" :value="mode">
              {{ S.layers.blendModes[mode] }}
            </option>
          </select>
        </label>
      </div>
      <div class="checks">
        <input ref="tipFile" type="file" hidden accept="image/png,image/jpeg" @change="importTip" />
        <button type="button" @click="tipFile?.click()">{{ S.brushPanel.load }}</button>
        <button v-if="b.tip" type="button" @click="b.tip = undefined">
          {{ S.brushPanel.remove }}
        </button>
        <span v-else>{{ S.brushPanel.hint }}</span>
      </div>
      <span v-if="error" role="alert">{{ error }}</span>
    </template>
  </div>
</template>
<style scoped>
.brush-popup {
  position: fixed;
  z-index: 200;
  display: grid;
  width: min(308px, calc(100vw - 8px));
  max-height: calc(100vh - 12px);
  overflow: auto;
  box-sizing: border-box;
  gap: 6px;
  padding: 10px;
  background: var(--ps-menu-bg);
  border: 1px solid var(--ps-menu-border);
  box-shadow: var(--ps-menu-shadow);
}
.row {
  display: grid;
  grid-template-columns: 1fr 140px;
}
input[type='range'] {
  width: 100%;
  accent-color: var(--ps-highlight);
}
canvas {
  width: 100%;
  background: var(--ps-canvas-bg);
  border: 1px solid var(--ps-separator);
}
.presets,
.checks,
.checks label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}
button {
  border: 1px solid var(--ps-border);
  background: var(--ps-chrome-gradient);
  padding: 3px 8px;
  border-radius: 2px;
  color: inherit;
}
button:hover {
  background: var(--ps-hover);
  border-color: var(--ps-highlight);
}
.presets button {
  flex: 1;
}
.checks {
  padding-top: 4px;
  border-top: 1px solid var(--ps-separator);
}
.checks span {
  color: var(--ps-text-muted);
}
</style>
