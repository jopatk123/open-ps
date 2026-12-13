<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { S } from '../../app/strings';
import NumberField from '../controls/NumberField.vue';
const props = defineProps<{ x: number; y: number }>();
const emit = defineEmits<{ close: [] }>();
const shell = useShellStore();
const brush = computed(() =>
  shell.activeToolId === 'clone' ? shell.toolOptions.clone : shell.toolOptions.brush,
);
const root = ref<HTMLElement>();
const left = Math.min(props.x, window.innerWidth - 230);
const top = Math.min(props.y, window.innerHeight - 148);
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
    @focusout="!root?.contains($event.relatedTarget as Node) && emit('close')"
  >
    <label v-for="key in ['size', 'hardness', 'opacity'] as const" :key="key">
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
    </label>
  </div>
</template>
<style scoped>
.brush-popup {
  position: fixed;
  z-index: 200;
  display: grid;
  width: 222px;
  gap: 6px;
  padding: 10px;
  background: var(--ps-menu-bg);
  border: 1px solid var(--ps-menu-border);
  box-shadow: var(--ps-menu-shadow);
}
label {
  display: grid;
  grid-template-columns: 1fr 90px;
}
input {
  width: 90px;
}
</style>
