<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import { useContentAwareFillStore } from '../../app/stores/contentAwareFill';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';

defineProps<{ disabled: boolean }>();
const caf = useContentAwareFillStore();
const workspace = useWorkspaceStore();
const canRetry = computed(() => {
  const tab = workspace.activeSummary;
  const result = caf.result;
  return (
    tab &&
    result &&
    tab.id === result.docId &&
    tab.activeLayerId === result.layerId &&
    workspace.activeDocument()?.history.revision === result.revision
  );
});
function run() {
  workspace.commitLayerOpacity();
  const doc = workspace.activeDocument();
  if (doc) void caf.run(doc, canRetry.value ? 'retry' : 'layer');
}
let restore: (() => void) | undefined;
function compare(event: PointerEvent) {
  const view = workspace.activeView();
  const reset = view?.previewWithoutActiveLayer();
  if (!reset) return;
  const button = event.currentTarget as HTMLElement;
  button.setPointerCapture(event.pointerId);

  workspace.bumpView();
  restore = () => {
    reset();
    workspace.bumpView();
    restore = undefined;
  };
}
watch(canRetry, (valid) => {
  if (!valid) restore?.();
});
onBeforeUnmount(() => restore?.());
</script>
<template>
  <button class="ps-btn" :disabled="disabled" @click="run">
    {{ canRetry ? S.workbench.again : S.workbench.fillLayer }}
  </button>
  <button
    v-if="canRetry"
    class="ps-btn"
    @pointerdown.left="compare"
    @lostpointercapture="restore?.()"
    @blur="restore?.()"
  >
    {{ S.workbench.compare }}
  </button>
  <label v-else><input v-model="caf.expand" type="checkbox" />{{ S.workbench.expand }}</label>
</template>
