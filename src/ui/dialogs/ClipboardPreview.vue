<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import type { PixelBlock } from '../../app/clipboard';
import { S } from '../../app/strings';
const props = defineProps<{ pixels: PixelBlock }>();
const canvas = ref<HTMLCanvasElement>();
watchEffect(() => {
  const { width, height, data } = props.pixels;
  const ctx = canvas.value?.getContext('2d');
  if (!ctx) return;
  // 只采样缩略图，避免再分配一张原尺寸画布。
  const scale = Math.min(160 / width, 112 / height);
  const w = (ctx.canvas.width = Math.max(1, Math.round(width * scale)));
  const h = (ctx.canvas.height = Math.max(1, Math.round(height * scale)));
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const offset = (Math.floor((y * height) / h) * width + Math.floor((x * width) / w)) * 4;
      image.data.set(data.subarray(offset, offset + 4), (y * w + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
});
</script>
<template><canvas ref="canvas" :aria-label="S.dialogs.new.preview" /></template>
<style scoped>
canvas {
  max-width: 80px;
  max-height: 56px;
  background: repeating-conic-gradient(#ddd 0 25%, white 0 50%) 0 0/10px 10px;
  box-shadow: 0 0 0 1px var(--ps-border);
}
</style>
