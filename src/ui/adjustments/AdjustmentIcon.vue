<script setup lang="ts">
import { names, type Adjustment } from '../../lib/adjustments/model';
defineProps<{ value: Adjustment }>();
</script>
<template>
  <span class="thumb" :title="names[value.kind]">
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      stroke="currentColor"
      stroke-width="1.5"
      fill="none"
      aria-hidden="true"
    >
      <path v-if="value.kind === 'curves'" d="M3 3V21H21M3 20C16 20 8 4 21 4" />
      <path
        v-else-if="value.kind === 'levels'"
        fill="currentColor"
        d="M3 20V17H5V12H7V6H9V11H11V16H14V9H16V5H18V14H20V20Z"
      />
      <g v-else-if="value.kind === 'colorBalance'">
        <path d="M12 3V20M7 20H17M3 6H21M6 6L2 14H10ZM18 6L14 14H22Z" />
        <path fill="currentColor" d="M2 14Q6 19 10 14M14 14Q18 19 22 14" />
      </g>
      <g v-else-if="value.kind === 'brightnessContrast'">
        <circle cx="12" cy="12" r="6" />
        <path d="M12 1V4M12 20V23M1 12H4M20 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4" />
        <path fill="currentColor" d="M12 6A6 6 0 0 0 12 18Z" />
      </g>
      <g v-else-if="value.kind === 'hueSaturation'">
        <path d="M2 6H22M2 12H22M2 18H22" />
        <path stroke-width="4" d="M6 3V9M17 9V15M10 15V21" />
      </g>
      <g v-else-if="value.kind === 'vibrance'">
        <path d="M2 5H22L12 21Z" />
        <path fill="currentColor" d="M7 5H17L12 14Z" />
      </g>
      <g v-else>
        <rect x="3" y="3" width="18" height="18" />
        <path d="M3 3H21L3 21Z" fill="currentColor" />
      </g>
    </svg>
    <span v-if="value.clipped">↳</span>
  </span>
</template>
<style scoped>
.thumb {
  position: relative;
  display: grid;
  place-items: center;
  width: 30px;
  height: 26px;
  color: #333;
  background: #eee;
  border: 1px solid #777;
}
.thumb span {
  position: absolute;
  bottom: -2px;
  left: -5px;
  color: white;
  background: #444;
  font-size: 12px;
  line-height: 12px;
}
</style>
