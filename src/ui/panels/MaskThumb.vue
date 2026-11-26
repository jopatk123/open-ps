<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  cancelLayerThumbPaint,
  LAYER_THUMB_MAX,
  paintMaskThumb,
  scheduleLayerThumbPaint,
} from '../../app/layerThumbs';
import { useWorkspaceStore, type LayerSummary } from '../../app/stores/workspace';
import type { DocumentId } from '../../lib/id';

const props = defineProps<{
  documentId: DocumentId;
  layer: LayerSummary;
}>();

const workspace = useWorkspaceStore();
const canvas = ref<HTMLCanvasElement | null>(null);

watch(
  [canvas, () => props.documentId, () => props.layer.id, () => props.layer.thumbVersion],
  ([el, documentId, layerId], _, onCleanup) => {
    if (!el) return;
    scheduleLayerThumbPaint(el, () => {
      const layer = workspace.documentOf(documentId)?.layerById(layerId);
      if (layer) paintMaskThumb(el, layer);
    });
    onCleanup(() => cancelLayerThumbPaint(el));
  },
  { flush: 'post' },
);
</script>

<template>
  <canvas
    ref="canvas"
    class="thumb"
    :width="LAYER_THUMB_MAX"
    :height="LAYER_THUMB_MAX"
    :data-mask-version="layer.thumbVersion"
  />
</template>

<style scoped>
.thumb {
  display: block;
  border: 1px solid #777;
}
</style>
