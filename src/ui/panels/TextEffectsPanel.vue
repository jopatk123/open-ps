<script setup lang="ts">
import { computed } from 'vue';
import { S } from '../../app/strings';
import { textPresets, type TextEffects } from '../../app/textPresets';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { useUiStore } from '../../app/stores/ui';
import NumberField from '../controls/NumberField.vue';

defineProps<{ locked: boolean }>();
const shell = useShellStore(),
  workspace = useWorkspaceStore(),
  ui = useUiStore();
const C = S.textEffects;
const effects = computed(() => shell.toolOptions.text.effects);
const groups = [
  { key: 'stroke', color: 'strokeColor', fields: [['strokeWidth', 64, ' px']] },
  {
    key: 'shadow',
    color: 'shadowColor',
    fields: [
      ['shadowOpacity', 100, '%'],
      ['shadowDistance', 256, ' px'],
      ['shadowBlur', 128, ' px'],
      ['shadowAngle', 360, '°'],
    ],
  },
  {
    key: 'background',
    color: 'backgroundColor',
    fields: [
      ['backgroundOpacity', 100, '%'],
      ['padding', 256, ' px'],
      ['radius', 256, ' px'],
    ],
  },
] as const;

function change(patch: Partial<TextEffects>, gesture = false) {
  workspace.patchTextStyle({ effects: { ...effects.value, ...patch } }, gesture);
}
function save() {
  const options = shell.toolOptions.text;
  shell.savedTextStyle = {
    color: shell.foregroundColor,
    options: { ...options, effects: { ...effects.value } },
  };
  ui.showToast(C.saved);
}
function apply(event: Event) {
  const el = event.target as HTMLSelectElement;
  const style =
    el.value === 'mine' ? shell.savedTextStyle : textPresets[el.value as keyof typeof textPresets];
  if (style)
    workspace.patchTextStyle(
      { ...style.options, effects: { ...style.options.effects } },
      false,
      style.color,
    );
  el.value = '';
}
</script>

<template>
  <details class="effects">
    <summary>{{ C.title }}</summary>
    <div class="presets">
      <select class="ps-select" :disabled="locked" :aria-label="C.preset" @change="apply">
        <option value="" disabled selected>{{ C.preset }}</option>
        <option v-if="shell.savedTextStyle" value="mine">{{ C.mine }}</option>
        <option v-for="(name, key) in C.names" :key="key" :value="key">{{ name }}</option>
      </select>
      <button class="ps-btn" :title="C.saveHint" :disabled="locked" @click="save">
        {{ C.save }}
      </button>
    </div>
    <div v-for="group in groups" :key="group.key" class="group">
      <div class="head">
        <label
          ><input
            type="checkbox"
            :checked="effects[group.key]"
            :disabled="locked"
            @change="change({ [group.key]: !effects[group.key] })"
          />{{ C[group.key] }}</label
        >
        <input
          type="color"
          :value="effects[group.color]"
          :aria-label="C[group.key] + C.color"
          :title="C[group.key] + C.color"
          :disabled="locked"
          @change="
            change({ [group.color]: ($event.target as HTMLInputElement).value, [group.key]: true })
          "
        />
      </div>
      <div v-if="effects[group.key]" class="fields">
        <NumberField
          v-for="[key, max, suffix] in group.fields"
          :key="key"
          :label="C[key]"
          :aria-label="C[group.key] + C[key]"
          :model-value="effects[key]"
          :min="key === 'strokeWidth' ? 1 : 0"
          :max="max"
          :suffix="suffix"
          :width="45"
          :disabled="locked"
          @update:model-value="change({ [key]: $event }, true)"
          @change-end="workspace.commitTextStyleGesture()"
        />
      </div>
    </div>
  </details>
</template>

<style scoped>
.effects {
  border-top: 1px solid var(--ps-border);
  font-size: var(--ps-font-size-small);
}
summary {
  cursor: pointer;
  line-height: var(--ps-control-h);
  font-weight: bold;
}
.head,
.head label,
.presets {
  display: flex;
  align-items: center;
  gap: 4px;
}
.head {
  justify-content: space-between;
}
.presets select {
  min-width: 0;
  flex: 1;
}
.presets button {
  min-width: 0;
  padding: 0 5px;
}
.group {
  margin-top: 5px;
  padding-top: 4px;
  border-top: 1px solid var(--ps-border);
}
input[type='color'] {
  width: 35px;
  height: 19px;
  border: 1px solid var(--ps-input-border);
  background: transparent;
  padding: 0;
  cursor: pointer;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(93px, 1fr));
  gap: 4px;
  margin: 4px 0;
}
</style>
