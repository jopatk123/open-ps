<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import {
  cancelLayerThumbPaint,
  paintLayerThumb,
  scheduleLayerThumbPaint,
  thumbDisplaySize,
} from '../../app/layerThumbs';
import { useWorkspaceStore, type LayerSummary } from '../../app/stores/workspace';
import type { DocumentId } from '../../lib/id';
import Icon from '../icons/Icon.vue';

const props = defineProps<{
  documentId: DocumentId;
  layer: LayerSummary;
}>();

const workspace = useWorkspaceStore();
const canvas = ref<HTMLCanvasElement | null>(null);

function surfaceSize() {
  const surface = workspace.documentOf(props.documentId)?.layerById(props.layer.id)?.surface;
  return thumbDisplaySize(surface?.width ?? 1, surface?.height ?? 1);
}

const size = ref(surfaceSize());

function paint() {
  const el = canvas.value;
  const layer = workspace.documentOf(props.documentId)?.layerById(props.layer.id);
  if (!el || !layer) return;
  size.value = surfaceSize();
  paintLayerThumb(el, layer);
}

watch(
  () => [props.documentId, props.layer.id, props.layer.thumbVersion] as const,
  () => {
    if (!canvas.value || props.layer.isText) return;
    scheduleLayerThumbPaint(canvas.value, paint);
  },
  { flush: 'post' },
);

watch(canvas, (el) => {
  if (!el || props.layer.isText) return;
  scheduleLayerThumbPaint(el, paint);
});

onBeforeUnmount(() => {
  if (canvas.value) cancelLayerThumbPaint(canvas.value);
});
</script>

<template>
  <span v-if="layer.isText" class="thumb text-thumb"><Icon name="text" :size="18" /></span>
  <canvas
    v-else
    ref="canvas"
    class="thumb ps-checker"
    :width="size.width"
    :height="size.height"
    :data-thumb-version="layer.thumbVersion"
  />
</template>

<style scoped>
.thumb {
  display: block;
  --checker: 6px;
  border: 1px solid #777;
}

.text-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  color: var(--ps-text);
  background: var(--ps-chrome-bg-light);
}
</style>
