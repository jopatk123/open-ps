<script setup lang="ts">
import { computed } from 'vue';
import { useContentAwareFillStore } from '../../app/stores/contentAwareFill';
import { S } from '../../app/strings';

const caf = useContentAwareFillStore();
const title = S.commands['edit.contentAwareFill'];
const percent = computed(() => Math.round((caf.job?.progress ?? 0) * 100));
</script>

<template>
  <section v-if="caf.job" class="caf-progress" :aria-label="title">
    <label for="caf-progress">{{ title }}</label>
    <progress id="caf-progress" :value="percent" max="100" />
    <button type="button" class="ps-btn" @click="caf.cancel()">
      {{ S.dialogs.cancel }}
    </button>
  </section>
</template>

<style scoped>
.caf-progress {
  position: fixed;
  z-index: 120;
  bottom: 34px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 24px);
  padding: 8px 10px;
  border: 1px solid var(--ps-border-strong);
  background: var(--ps-dialog-bg);
  box-shadow: var(--ps-dialog-shadow);
  white-space: nowrap;
}

.caf-progress progress {
  width: clamp(60px, 16vw, 160px);
  accent-color: var(--ps-highlight);
}
</style>
