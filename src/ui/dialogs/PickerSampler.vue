<script setup lang="ts">
import { ref } from 'vue';
import { useWorkspaceStore } from '../../app/stores/workspace';
import type { RGB } from '../../lib/color';

const workspace = useWorkspaceStore();
const emit = defineEmits<{ sample: [color: RGB] }>();
const overImage = ref(false);

function track(event: PointerEvent) {
  if (!event.isPrimary) return;
  const area = event.currentTarget as HTMLElement;
  const host = area.closest('#app')?.querySelector('.canvas-host');
  const view = workspace.activeView();
  overImage.value = false;
  if (!host || !view) return;
  const rect = host.getBoundingClientRect();
  const x = event.clientX - rect.left,
    y = event.clientY - rect.top;
  if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return;
  const point = view.viewport.toDoc({ x, y });
  if (point.x < 0 || point.y < 0 || point.x >= view.doc.width || point.y >= view.doc.height) return;
  overImage.value = true;
  if (event.type === 'pointerdown' && event.button === 0) {
    area.setPointerCapture(event.pointerId);
  } else if (!area.hasPointerCapture(event.pointerId)) return;
  const color = workspace.sampleColor(point.x, point.y);
  if (color) emit('sample', color);
}
</script>

<template>
  <div
    data-keep-text-session
    class="sampling-area"
    :class="{ sampling: overImage }"
    @pointerdown.prevent="track"
    @pointermove="track"
    @pointerup="track"
  />
</template>

<style scoped>
.sampling-area {
  position: absolute;
  inset: 0;
  touch-action: none;
}
.sampling {
  cursor: crosshair;
}
</style>
