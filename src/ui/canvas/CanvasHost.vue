<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useShellStore } from '../../app/stores/shell';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';

const workspace = useWorkspaceStore();
const shell = useShellStore();
const host = ref<HTMLElement | null>(null);
const screen = ref<HTMLCanvasElement | null>(null);
const overlay = ref<HTMLCanvasElement | null>(null);

const grabbing = ref(false);
let lastX = 0;
let lastY = 0;
let observer: ResizeObserver | undefined;
let raf = 0;

const cursor = computed(() => {
  if (grabbing.value) return 'grabbing';
  if (shell.spaceDown) return 'grab';
  return 'default';
});

function measure() {
  const el = host.value;
  if (!el) return;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  workspace.setHostSize(el.clientWidth, el.clientHeight, dpr);
}

function paint() {
  raf = 0;
  const a = screen.value;
  const b = overlay.value;
  if (!a || !b || !workspace.activeSummary) return;
  workspace.paintActiveView(a, b);
}

function schedulePaint() {
  if (raf) return;
  raf = requestAnimationFrame(paint);
}

function onWheel(e: WheelEvent) {
  if (!workspace.activeSummary) return;
  e.preventDefault();
  const target = host.value;
  if (!target) return;
  const rect = target.getBoundingClientRect();
  workspace.handleCanvasWheel({
    deltaX: e.deltaX,
    deltaY: e.deltaY,
    deltaMode: e.deltaMode,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
    shiftKey: e.shiftKey,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
  });
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || !shell.spaceDown || !workspace.activeSummary) return;
  grabbing.value = true;
  lastX = e.clientX;
  lastY = e.clientY;
  host.value?.setPointerCapture(e.pointerId);
  e.preventDefault();
}

function onPointerMove(e: PointerEvent) {
  if (!grabbing.value) return;
  workspace.panBy(e.clientX - lastX, e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
}

function onPointerUp(e: PointerEvent) {
  if (!grabbing.value) return;
  grabbing.value = false;
  host.value?.releasePointerCapture(e.pointerId);
}

function preventGesture(e: Event) {
  e.preventDefault();
}

onMounted(() => {
  const el = host.value;
  if (!el) return;
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(el);
  }
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('gesturestart', preventGesture, { passive: false });
  el.addEventListener('gesturechange', preventGesture, { passive: false });
});

onBeforeUnmount(() => {
  observer?.disconnect();
  host.value?.removeEventListener('wheel', onWheel);
  host.value?.removeEventListener('gesturestart', preventGesture);
  host.value?.removeEventListener('gesturechange', preventGesture);
  if (raf) cancelAnimationFrame(raf);
});

watch(
  () => [workspace.activeDocumentId, workspace.viewEpoch, workspace.activeSummary?.id] as const,
  schedulePaint,
);
</script>

<template>
  <section
    ref="host"
    class="canvas-host"
    :style="{ cursor }"
    :aria-label="S.canvas.region"
    @contextmenu.prevent
    @dragstart.prevent
    @dragover.prevent
    @drop.prevent
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <canvas v-show="workspace.activeSummary" ref="screen" class="layer screen" />
    <canvas v-show="workspace.activeSummary" ref="overlay" class="layer overlay" />
  </section>
</template>

<style scoped>
.canvas-host {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: var(--ps-pasteboard);
  touch-action: none;
}

.layer {
  position: absolute;
  inset: 0;
  display: block;
}

.overlay {
  pointer-events: none;
}
</style>
