<script setup lang="ts">
import { ref } from 'vue';
import { useWorkspaceStore, LAYER_ORIGIN_MAX, LAYER_ORIGIN_MIN } from '../../app/stores/workspace';
import { useShellStore } from '../../app/stores/shell';
import { S } from '../../app/strings';
import Icon from '../icons/Icon.vue';

const workspace = useWorkspaceStore();
const shell = useShellStore();
const fields = ['cx', 'cy', 'width', 'height', 'rotation'] as const;
type TransformField = (typeof fields)[number];
const labels = { cx: 'X', cy: 'Y', width: 'W', height: 'H', rotation: '∠' };
const actions = ['flipX', 'flipY', 'left90', 'right90', 'halfTurn', 'reset'] as const;
const pixels = ref(false);
const draft = ref<{ field: TransformField; text: string; valid: boolean } | null>(null);
function isSize(field: TransformField) {
  return field === 'width' || field === 'height';
}
function display(field: TransformField) {
  const snapshot = workspace.transformParameters;
  if (!snapshot) return '';
  const { box, source } = snapshot;
  const n = isSize(field)
    ? Math.abs(box[field]) * (pixels.value ? 1 : 100 / source[field])
    : field === 'rotation'
      ? (box.rotation * 180) / Math.PI
      : box[field];
  return String(Number(n.toFixed(4)));
}

function preview(field: TransformField, text: string) {
  draft.value = { field, text, valid: false };
  const snapshot = workspace.transformParameters;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(%|px|°)?$/i.exec(text.trim());
  if (!snapshot || !match) return;
  let value = Number(match[1]);
  if (!Number.isFinite(value)) return;
  const unit = match[2]?.toLowerCase();
  if (isSize(field)) {
    if (unit === '°') return;
    if (unit === '%' || (!unit && !pixels.value)) value = (value * snapshot.source[field]) / 100;
    if (value < 1 || value > LAYER_ORIGIN_MAX) return;
  } else if (field === 'rotation') {
    if (unit && unit !== '°') return;
  } else if ((unit && unit !== 'px') || value < LAYER_ORIGIN_MIN || value > LAYER_ORIGIN_MAX)
    return;
  draft.value.valid = true;
  workspace.editTransform({ field, value });
}
function finishInput(e: MouseEvent) {
  const active = (e.currentTarget as HTMLElement).ownerDocument.activeElement;
  if (active instanceof HTMLInputElement) active.blur();
}
function keydown(e: KeyboardEvent, field: TransformField) {
  if (e.isComposing) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (draft.value && !draft.value.valid) return;
    (e.target as HTMLInputElement).blur();
    workspace.commitToolSession();
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    preview(field, String(Number(display(field)) + step));
  }
}
</script>

<template>
  <div class="transform-options" :title="S.options.freeTransformHint">
    <template v-for="field in fields" :key="field">
      <button
        v-if="field === 'height'"
        type="button"
        class="ps-icon-btn"
        :aria-pressed="shell.transformLinked"
        :aria-label="S.transform.link"
        :title="S.transform.link"
        @mousedown.prevent="finishInput"
        @click="shell.transformLinked = !shell.transformLinked"
      >
        <Icon name="link" :size="17" />
      </button>
      <label :title="S.transform[field]"
        >{{ labels[field] }}
        <input
          class="ps-input"
          type="text"
          :aria-label="S.transform[field]"
          :aria-invalid="draft?.field === field && !draft.valid"
          :value="draft?.field === field ? draft.text : display(field)"
          @focus="($event.target as HTMLInputElement).select()"
          @input="preview(field, ($event.target as HTMLInputElement).value)"
          @keydown="keydown($event, field)"
          @blur="draft = null"
        />
      </label>
      <button
        v-if="field === 'height'"
        type="button"
        class="ps-icon-btn"
        :title="S.transform.units"
        :aria-label="S.transform.units"
        @mousedown.prevent="finishInput"
        @click="pixels = !pixels"
      >
        {{ pixels ? 'px' : '%' }}
      </button>
      <span v-if="field === 'rotation'">°</span>
    </template>
    <label class="ps-check" :title="S.transform.snapHint" @mousedown.prevent="finishInput"
      ><input v-model="shell.transformSnap" type="checkbox" />{{ S.options.snap }}</label
    >
    <span class="ps-sep-v" />
    <button
      v-for="action in actions"
      :key="action"
      type="button"
      class="ps-icon-btn action"
      :class="{
        flipped:
          action === 'flipX'
            ? (workspace.transformParameters?.box.width ?? 0) < 0
            : action === 'flipY' && (workspace.transformParameters?.box.height ?? 0) < 0,
      }"
      :data-transform="action"
      :title="S.transform[action]"
      :aria-label="S.transform[action]"
      @mousedown.prevent="finishInput"
      @click="workspace.editTransform(action)"
    >
      <template v-if="action === 'reset'">{{ S.transform.resetShort }}</template>
      <template v-else-if="action === 'halfTurn'">180°</template>
      <Icon v-else :name="action" :size="17" />
    </button>
  </div>
</template>

<style scoped>
.transform-options,
label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
label {
  margin-left: 4px;
}
input[type='text'] {
  width: 64px;
  font-variant-numeric: tabular-nums;
}
input[aria-invalid='true'] {
  border-color: #cf5140;
}
[data-transform='reset'],
[data-transform='halfTurn'] {
  width: 36px;
  font-size: 12px;
}
.flipped {
  background: var(--ps-input-bg);
  box-shadow: inset 0 -2px #268cff;
}
.ps-sep-v {
  margin: 0 4px;
}
</style>
