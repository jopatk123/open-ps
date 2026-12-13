<script setup lang="ts">
import { computed } from 'vue';
import { PALETTE_SIZE, useShellStore } from '../../app/stores/shell';
import { S } from '../../app/strings';
const T = S.dialogs.colorPicker;
const shell = useShellStore();
defineProps<{ color: string }>();
defineEmits<{ choose: [hex: string] }>();
const standard = [
  '#000000',
  '#555555',
  '#aaaaaa',
  '#ffffff',
  '#ff0000',
  '#ff8000',
  '#ffff00',
  '#80ff00',
  '#00ff00',
  '#00ffff',
  '#0080ff',
  '#0000ff',
  '#8000ff',
  '#ff00ff',
  '#ff0080',
];
const rows = computed(() => [
  { label: T.recent, colors: shell.recentColors },
  { label: T.standard, colors: standard },
  { label: T.favorites, colors: shell.favoriteColors },
]);
</script>
<template>
  <div class="palette">
    <div v-for="row in rows" :key="row.label" class="row" role="group" :aria-label="row.label">
      <span>{{ row.label }}</span>

      <button
        v-for="hex in row.colors"
        :key="hex"
        type="button"
        :title="hex.toUpperCase()"
        :aria-label="hex.toUpperCase()"
        :aria-pressed="color === hex"
        :style="{ backgroundColor: hex }"
        @click="$emit('choose', hex)"
      />
      <span v-for="i in PALETTE_SIZE - row.colors.length" :key="i" class="empty" />
    </div>
  </div>
</template>
<style scoped>
.palette {
  display: grid;
  gap: 5px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--ps-bevel-dark);
}
.row {
  display: grid;
  grid-template-columns: 4.6em repeat(15, 1fr);
  gap: 4px;
  align-items: center;
}
button,
.empty {
  height: 20px;
  border: 1px solid var(--ps-bevel-dark);
  padding: 0;
}
.empty {
  background: var(--ps-chrome-bg-light);
  opacity: 0.6;
}
button {
  cursor: pointer;
  border-color: var(--ps-border);
}
button:hover,
button:focus-visible,
button[aria-pressed='true'] {
  outline: 1px solid var(--ps-focus-ring);
  outline-offset: 1px;
}
</style>
