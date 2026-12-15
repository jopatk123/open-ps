<script setup lang="ts">
import { S } from '../../app/strings';
const copy = S.adjustments;

import { computed, ref, watch } from 'vue';
import { curveTable, type Knot } from '../../lib/adjustments/curves';
const props = defineProps<{ points?: Knot[]; bins: number[]; channel: number }>();
const emit = defineEmits<{ input: [points: Knot[]]; commit: []; cancel: [] }>();
const selected = ref(0);
watch(
  () => props.points?.length,
  (n) => {
    if (n && selected.value >= n) selected.value = n - 1;
  },
);
const active = computed(() => props.points?.[selected.value]);
const color = computed(() => ['#303030', '#b72425', '#138543', '#1c59bd'][props.channel]);
const graph = computed(() =>
  props.points ? Array.from(curveTable(props.points), (v, x) => x + ',' + (255 - v)).join(' ') : '',
);
const histogram = computed(
  () => '0,255 ' + props.bins.map((v, x) => x + ',' + (255 - 250 * v)).join(' ') + ' 255,255',
);
const presets: Record<string, Knot[]> = {
  [copy.linear]: [
    [0, 0],
    [255, 255],
  ],
  [copy.brighten]: [
    [0, 0],
    [128, 164],
    [255, 255],
  ],
  [copy.darken]: [
    [0, 0],
    [128, 92],
    [255, 255],
  ],
  [copy.contrast]: [
    [0, 0],
    [64, 43],
    [191, 212],
    [255, 255],
  ],
  [copy.fade]: [
    [0, 28],
    [128, 134],
    [255, 235],
  ],
};
function preset(e: Event) {
  const el = e.target as HTMLSelectElement;
  if (!el.value) return;
  selected.value = 0;
  emit('input', structuredClone(presets[el.value]!));
  emit('commit');
  el.value = '';
}
function position(e: PointerEvent): Knot {
  const r = (e.currentTarget as SVGElement).getBoundingClientRect();
  return [
    Math.round(((e.clientX - r.left) * 255) / r.width),
    Math.round(((r.bottom - e.clientY) * 255) / r.height),
  ];
}
function down(e: PointerEvent) {
  if (!props.points || e.button !== 0) return;
  const [x, y] = position(e);
  const points = props.points.slice();
  let i = points.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 10);
  if (i < 0) {
    i = points.findIndex((p) => p[0] >= x);
    if (i < 0) i = points.length - 1;
    if (x > 0 && x < 255 && points[i]![0] !== x) {
      points.splice(i, 0, [x, Math.min(255, Math.max(0, y))]);
      emit('input', points);
    }
  }
  selected.value = i;
  (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
}
function update(x: number, y: number) {
  const points = props.points!.slice(),
    i = selected.value;
  if (!points[i]) return;
  const left = points[i - 1],
    right = points[i + 1];
  points[i] = [
    left && right ? Math.max(left[0] + 1, Math.min(right[0] - 1, x)) : points[i]![0],
    Math.max(0, Math.min(255, y)),
  ];
  emit('input', points);
}
function remove() {
  const points = props.points!.slice();
  if (selected.value <= 0 || selected.value >= points.length - 1) return;
  points.splice(selected.value, 1);
  selected.value--;
  emit('input', points);
  emit('commit');
}
function move(e: PointerEvent, end = false) {
  if (!(e.currentTarget as SVGElement).hasPointerCapture(e.pointerId)) return;
  const [x, y] = position(e);
  if (
    end &&
    selected.value > 0 &&
    selected.value < props.points!.length - 1 &&
    (x < -8 || y < -8 || x > 263 || y > 263)
  ) {
    remove();
    return;
  }
  if (!end) update(x, y);
  else emit('commit');
}
function numberChange(e: Event, axis: number) {
  const pair = active.value!.slice() as Knot;
  const n = (e.target as HTMLInputElement).valueAsNumber;
  if (Number.isFinite(n)) pair[axis] = Math.round(n);
  update(...pair);
  emit('commit');
}
</script>
<template>
  <select v-if="points" :aria-label="copy.presets" @change="preset">
    <option value="">{{ copy.preset }}</option>
    <option v-for="(_, label) in presets" :key="label">{{ label }}</option>
  </select>
  <svg
    viewBox="0 0 255 255"
    preserveAspectRatio="none"
    :class="{ chart: points }"
    :aria-label="points ? copy.points : copy.histogram"
    @pointerdown.prevent="down"
    @pointermove="move"
    @pointerup="move($event, true)"
    @pointercancel="emit('cancel')"
  >
    <polygon :points="histogram" fill="#999" stroke="#999" stroke-width="1.6" />
    <template v-if="points">
      <path
        d="M0 64H255M0 128H255M0 192H255M64 0V255M128 0V255M192 0V255M0 255L255 0"
        stroke="#bbb"
        stroke-dasharray="3 3"
      />
      <polyline :points="graph" fill="none" :stroke="color" stroke-width="2.4" />
      <circle
        v-for="([x, y], i) in points"
        :key="i"
        :cx="x"
        :cy="255 - y"
        r="4.8"
        :fill="selected === i ? color : 'white'"
        :stroke="color"
        stroke-width="2"
      />
    </template>
  </svg>
  <div v-if="points && active" class="coords">
    <label
      >{{ copy.input }}
      <input
        type="number"
        min="0"
        max="255"
        :disabled="!selected || selected === points.length - 1"
        :value="active[0]"
        @change="numberChange($event, 0)"
    /></label>
    <label
      >{{ copy.output }}
      <input type="number" min="0" max="255" :value="active[1]" @change="numberChange($event, 1)"
    /></label>
    <button
      :title="copy.remove"
      :disabled="!selected || selected === points.length - 1"
      @click="remove"
    >
      −
    </button>
  </div>
</template>
<style scoped>
svg {
  display: block;
  width: 100%;
  height: 62px;
  background: #eee;
  border: 1px solid #777;
  margin: 7px 0;
  overflow: visible;
}
.chart {
  width: min(100%, 188px);
  height: auto;
  aspect-ratio: 1;
  margin: 8px auto;
  touch-action: none;
  cursor: crosshair;
}
.coords {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
input {
  width: 50px;
}
select {
  max-width: 94px;
  float: right;
}
</style>
