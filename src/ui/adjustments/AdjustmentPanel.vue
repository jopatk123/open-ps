<script setup lang="ts">
import { S } from '../../app/strings';
const copy = S.adjustments;

import { computed, ref, shallowRef, watch, toRaw, onBeforeUnmount } from 'vue';
import { adjustmentHistogram, previewAdjustment, setAdjustment } from '../../app/adjustments';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { useUiStore } from '../../app/stores/ui';
import { defaults, names, type Adjustment } from '../../lib/adjustments/model';
import { channels, type Knot } from '../../lib/adjustments/curves';
import CurveEditor from './CurveEditor.vue';
import { fields } from './fields';
const props = defineProps<{ value: Adjustment; locked: boolean }>();
const store = useWorkspaceStore(),
  ui = useUiStore();
const index = ref(props.value.kind === 'colorBalance' ? 1 : 0);
const draft = shallowRef(structuredClone(toRaw(props.value)));
const sliders = computed(() => fields(draft.value, index.value));
const revision = computed(() => {
  const tab = store.activeSummary;
  return tab ? store.activeDocument()?.history.revision : undefined;
});
const bins = computed(() => {
  if (revision.value === undefined || !['curves', 'levels'].includes(props.value.kind)) return [];
  return adjustmentHistogram(store, index.value);
});
const canClip = computed(() => {
  const lower = store.activeSummary?.layers
    .slice(0, store.activeLayerIndex)
    .reverse()
    .find((l) => !l.adjustment?.clipped);
  return !!lower && !lower.adjustment;
});
let frame = 0;
const view = store.views.get(store.activeDocumentId);
function clear() {
  cancelAnimationFrame(frame);
  frame = 0;
  if (view?.adjustmentPreview) {
    view.adjustmentPreview = null;
    store.viewEpoch++;
  }
}
function resetDraft() {
  clear();
  draft.value = structuredClone(toRaw(props.value));
}
watch([() => props.value, () => props.locked], resetDraft);
onBeforeUnmount(clear);
function input() {
  draft.value = { ...draft.value };
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      previewAdjustment(store, draft.value);
    });
}
function change(i: number, e: Event, commitNow = false) {
  const el = e.target as HTMLInputElement;
  const f = sliders.value[i]!;
  const n = el.valueAsNumber;
  if (Number.isFinite(n)) {
    const v = Math.round(Math.min(f.max, Math.max(f.min, n)) / f.step) * f.step;
    f.write(Number(v.toFixed(2)));
  }
  if (commitNow) {
    commit();
    el.value = String(fields(draft.value, index.value)[i]!.value);
  } else input();
}
function commit() {
  clear();
  setAdjustment(store, draft.value);
  draft.value = { ...draft.value };
}
function reset() {
  draft.value = { ...defaults(draft.value.kind), clipped: draft.value.clipped };
  commit();
}
function curve(points: Knot[]) {
  if (draft.value.kind !== 'curves') return;
  draft.value.channels[index.value] = points;
  input();
}
function clip() {
  if (draft.value.clipped) delete draft.value.clipped;
  else draft.value.clipped = true;
  commit();
}
</script>
<template>
  <section class="adjustments" :aria-label="copy.panel">
    <button
      class="heading"
      :aria-expanded="!ui.adjustmentCollapsed"
      @click="ui.adjustmentCollapsed = !ui.adjustmentCollapsed"
    >
      {{ ui.adjustmentCollapsed ? '▸' : '▾' }} {{ copy.title }} · {{ names[draft.kind] }}
    </button>
    <fieldset
      v-if="!ui.adjustmentCollapsed"
      :disabled="locked"
      :inert.attr="locked ? true : undefined"
    >
      <template v-if="draft.kind === 'curves' || draft.kind === 'levels'">
        <select v-model.number="index" :aria-label="copy.channel">
          <option v-for="(name, i) in channels" :key="name" :value="i">{{ name }}</option>
        </select>
        <CurveEditor
          :key="index"
          :channel="index"
          :points="draft.kind === 'curves' ? draft.channels[index] : undefined"
          :bins="bins"
          @input="curve"
          @commit="commit"
          @cancel="resetDraft"
        />
      </template>
      <template v-if="draft.kind === 'hueSaturation'">
        <select v-model.number="index" :disabled="draft.colorize" :aria-label="copy.colors">
          <option v-for="(name, i) in copy.ranges" :key="name" :value="i">
            {{ name }}
          </option>
        </select>
        <label
          ><input
            v-model="draft.colorize"
            type="checkbox"
            @change="
              index = 0;
              commit();
            "
          />{{ copy.colorize }}</label
        >
      </template>
      <template v-if="draft.kind === 'colorBalance'">
        <select v-model.number="index" :aria-label="copy.range">
          <option v-for="(name, i) in copy.tones" :key="name" :value="i">
            {{ name }}
          </option>
        </select>
        <label
          ><input v-model="draft.preserve" type="checkbox" @change="commit" />{{
            copy.preserve
          }}</label
        >
      </template>
      <div
        v-for="(f, i) in sliders"
        :key="f.label"
        class="slider"
        :class="{ compact: draft.kind === 'levels' }"
      >
        <span>{{ f.label }}</span>
        <input
          type="number"
          :aria-label="f.label + copy.value"
          :value="f.value"
          :min="f.min"
          :max="f.max"
          :step="f.step"
          @change="change(i, $event, true)"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <input
          type="range"
          :aria-label="f.label"
          :style="
            f.gradient ? { backgroundImage: 'linear-gradient(to right,' + f.gradient + ')' } : {}
          "
          :min="f.min"
          :max="f.max"
          :step="f.step"
          :value="f.value"
          @input="change(i, $event)"
          @change="commit"
          @dblclick="
            f.write(f.reset);
            commit();
          "
          @pointercancel="resetDraft"
        />
      </div>
      <div class="actions">
        <button
          :aria-pressed="!!draft.clipped"
          :disabled="!draft.clipped && !canClip"
          :title="canClip ? copy.clipHint : copy.missingBase"
          @click="clip"
        >
          {{ draft.clipped ? copy.release : copy.clip }}
        </button>
        <button v-if="draft.kind !== 'invert'" @click="reset">{{ copy.reset }}</button>
      </div>
    </fieldset>
  </section>
</template>
<style scoped>
.adjustments {
  background: var(--ps-panel-bg);
  font-size: 12px;
  flex: none;
  max-height: 45vh;
  overflow: auto;
  border-bottom: 1px solid var(--ps-border);
}
.heading {
  position: sticky;
  top: 0;
  width: 100%;
  text-align: left;
  background: var(--ps-chrome-gradient);
  border: 0;
  border-bottom: 1px solid var(--ps-border);
  padding: 4px 8px;
  z-index: 1;
}
fieldset {
  min-width: 0;
  border: 0;
  padding: 8px 12px;
  margin: 0;
}
.slider {
  display: grid;
  grid-template-columns: 1fr 58px;
  align-items: center;
  gap: 2px;
  margin: 5px 0;
}
input[type='number'] {
  width: 100%;
  text-align: right;
}
input[type='range'] {
  grid-column: 1/-1;
  width: 100%;
  height: 13px;
  margin: 0;
  accent-color: #575757;
  background-size: 100% 6px;
  background-repeat: no-repeat;
  background-position: center;
  cursor: pointer;
}
input[type='range'][style*='gradient'] {
  appearance: none;
}
.compact {
  grid-template-columns: 54px 1fr 56px;
}
.compact input[type='range'] {
  grid-column: 2;
  grid-row: 1;
}
.actions {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  margin-top: 6px;
}
.actions button {
  border: 1px solid var(--ps-bevel-dark);
  background: var(--ps-chrome-gradient);
  padding: 3px 6px;
}
.actions button[aria-pressed='true'] {
  background: var(--ps-highlight);
  color: white;
}
select {
  margin-right: 8px;
}
label {
  white-space: nowrap;
}
</style>
