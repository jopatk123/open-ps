<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  cancelLayerThumbPaint,
  LAYER_THUMB_MAX,
  paintLayerThumb,
  scheduleLayerThumbPaint,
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

// 缩略图尺寸由绘制函数设置，避免绘制后再次修改画布尺寸而清空像素。
watch(
  [canvas, () => props.documentId, () => props.layer.id, () => props.layer.thumbVersion],
  ([el, documentId, layerId], _, onCleanup) => {
    if (!el) return;
    scheduleLayerThumbPaint(el, () => {
      const layer = workspace.documentOf(documentId)?.layerById(layerId);
      if (layer) paintLayerThumb(el, layer);
    });
    onCleanup(() => cancelLayerThumbPaint(el));
  },
  { flush: 'post' },
);
</script>

<template>
  <span v-if="layer.isText" class="thumb text-thumb"><Icon name="text" :size="18" /></span>
  <canvas
    v-else
    ref="canvas"
    class="thumb ps-checker"
    :width="LAYER_THUMB_MAX"
    :height="LAYER_THUMB_MAX"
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
