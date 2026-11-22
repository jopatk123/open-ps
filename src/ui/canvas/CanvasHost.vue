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

const GRAB_POINTER_BUTTON = 0;
const PINCH_STEP_RATIO = 1.15;
const grab = ref<{ id: number; x: number; y: number } | null>(null);
let gestureScale: number | null = null;
let observer: ResizeObserver | undefined;
let resolution: MediaQueryList | undefined;
let measuredDpr = 0;
let raf = 0;

const cursor = computed(() => {
  if (!workspace.activeDocumentId) return 'default';
  if (grab.value) return 'grabbing';
  if (shell.spaceDown) return 'grab';
  return 'default';
});

function measure() {
  const el = host.value;
  if (!el) return;
  const dpr = window.devicePixelRatio || 1;
  if (dpr !== measuredDpr && typeof window.matchMedia === 'function') {
    resolution?.removeEventListener('change', measure);
    resolution = window.matchMedia(`(resolution: ${dpr}dppx)`);
    resolution.addEventListener('change', measure);
  }
  measuredDpr = dpr;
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
  if (!workspace.activeDocumentId || !host.value) return;
  e.preventDefault();
  if (gestureScale !== null && e.ctrlKey) return;
  const rect = host.value.getBoundingClientRect();
  const deltaMode = e.deltaMode;
  workspace.handleCanvasWheel({
    deltaX: e.deltaX,
    deltaY: e.deltaY,
    deltaMode,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
    shiftKey: e.shiftKey,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
  });
}

function onPointerDown(e: PointerEvent) {
  const el = host.value;
  if (e.button !== GRAB_POINTER_BUTTON || grab.value || !workspace.activeDocumentId || !el) return;
  if (!shell.spaceDown) return;
  el.setPointerCapture(e.pointerId);
  grab.value = { id: e.pointerId, x: e.clientX, y: e.clientY };
  e.preventDefault();
}

function onPointerMove(e: PointerEvent) {
  const pointer = grab.value;
  if (pointer?.id !== e.pointerId) return;
  workspace.panBy(e.clientX - pointer.x, e.clientY - pointer.y);
  pointer.x = e.clientX;
  pointer.y = e.clientY;
}

function stopGrab() {
  const pointer = grab.value;
  if (!pointer) return;
  grab.value = null;
  if (host.value?.hasPointerCapture(pointer.id)) host.value.releasePointerCapture(pointer.id);
}

function onPointerEnd(e: PointerEvent) {
  if (grab.value?.id === e.pointerId) stopGrab();
}

// Safari 的 GestureEvent.scale 是相对手势起点的倍数。
function onGestureStart(e: Event) {
  if (!workspace.activeDocumentId) return;
  e.preventDefault();
  gestureScale = 1;
}

function onGestureChange(e: Event) {
  if (gestureScale === null || !host.value) return;
  e.preventDefault();
  const { scale, clientX, clientY } = e as Event & {
    scale: number;
    clientX: number;
    clientY: number;
  };
  if (!Number.isFinite(scale) || scale <= 0) return;
  const ratio = scale / gestureScale;
  if (ratio > 1 / PINCH_STEP_RATIO && ratio < PINCH_STEP_RATIO) return;
  gestureScale = scale;
  const rect = host.value.getBoundingClientRect();
  workspace.zoomByStop(ratio > 1 ? 1 : -1, { x: clientX - rect.left, y: clientY - rect.top });
}

function onGestureEnd() {
  gestureScale = null;
}

onMounted(() => {
  const el = host.value;
  if (!el) return;
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(el);
  }
  window.addEventListener('resize', measure);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('gesturestart', onGestureStart, { passive: false });
  el.addEventListener('gesturechange', onGestureChange, { passive: false });
  el.addEventListener('gestureend', onGestureEnd);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  resolution?.removeEventListener('change', measure);
  window.removeEventListener('resize', measure);
  stopGrab();
  host.value?.removeEventListener('wheel', onWheel);
  host.value?.removeEventListener('gesturestart', onGestureStart);
  host.value?.removeEventListener('gesturechange', onGestureChange);
  host.value?.removeEventListener('gestureend', onGestureEnd);
  if (raf) cancelAnimationFrame(raf);
});

watch([() => workspace.activeDocumentId, () => workspace.viewEpoch], schedulePaint);
watch(() => workspace.activeDocumentId, onGestureEnd, { flush: 'sync' });
watch(() => [workspace.activeDocumentId, shell.spaceDown], stopGrab, { flush: 'sync' });
</script>

<template>
  <section
    ref="host"
    class="canvas-host"
    tabindex="-1"
    :style="{ cursor }"
    :aria-label="S.canvas.region"
    @contextmenu.prevent
    @dragstart.prevent
    @dragover.prevent
    @drop.prevent
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerEnd"
    @pointercancel="onPointerEnd"
    @lostpointercapture="onPointerEnd"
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
