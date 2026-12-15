<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import TextEditor from './TextEditor.vue';
import { startBrushAdjustment } from './brushAdjustment';
import { isEditableTarget } from '../../app/keyboard';
import { useWorkspaceStore } from '../../app/stores/workspace';
import { S } from '../../app/strings';
import { useCrossDocumentDrag } from './useCrossDocumentDrag';

const workspace = useWorkspaceStore();
const host = ref<HTMLElement | null>(null);
const screen = ref<HTMLCanvasElement | null>(null);
const overlay = ref<HTMLCanvasElement | null>(null);

const PRIMARY_POINTER_BUTTON = 0;
const ANTS_MS = 120;
let gestureScale: number | null = null;
let observer: ResizeObserver | undefined;
let resolution: MediaQueryList | undefined;
let measuredDpr = 0;
let raf = 0;
let needsFullPaint = false;
let antsTimer = 0;
let captured: number | null = null;
let pointerLossTimer: number | undefined;
let recapturing = false;
const crossDrag = useCrossDocumentDrag(host, schedulePaint, releaseCapture);
const { dropReady } = crossDrag;

const cursor = computed(() => workspace.canvasCursor);
const editor = computed(() => workspace.textEditorCss);
const textInput = ref<InstanceType<typeof TextEditor> | null>(null);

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
  const overlayOnly = !needsFullPaint;
  needsFullPaint = false;
  const a = screen.value;
  const b = overlay.value;
  if (!a || !b || !workspace.activeSummary) return;
  workspace.paintActiveView(a, b, overlayOnly, crossDrag.preview());
}

function schedulePaint() {
  needsFullPaint = true;
  scheduleOverlay();
}

function scheduleOverlay() {
  if (!raf) raf = requestAnimationFrame(paint);
}

function onDoubleClick(e: MouseEvent) {
  if (!workspace.transformSession || e.button !== 0) return;
  const screen = toScreen(e);
  if (screen) workspace.commitTransformAt(screen);
}

function toScreen(e: MouseEvent) {
  const el = host.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function toInput(e: PointerEvent) {
  const el = host.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const coalesced = (e.getCoalescedEvents?.() ?? []).map((event) => ({
    pressure: event.pressure,
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  }));
  return {
    screenX: screen.x,
    screenY: screen.y,
    pressure: e.pressure,
    pen: e.pointerType === 'pen',
    buttons: e.buttons,
    shift: e.shiftKey,
    alt: e.altKey,
    ctrl: e.ctrlKey || e.metaKey,
    coalesced,
  };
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
  if (
    captured === null &&
    !workspace.toolSession &&
    startBrushAdjustment(e, () => workspace.bumpOverlay())
  )
    return;
  if (e.button !== PRIMARY_POINTER_BUTTON || captured !== null || !el) return;
  if (
    workspace.activeDocumentId &&
    !workspace.textEditor &&
    isEditableTarget(el.ownerDocument.activeElement)
  ) {
    // 先让面板输入框失焦提交，再用最新的图层属性处理画布操作。
    el.focus({ preventScroll: true });
  }
  const ev = toInput(e);
  if (!ev) return;
  const capturedPointer = workspace.handleCanvasPointer('down', e.pointerId, ev);
  if (workspace.textEditor) {
    // 文字工具不 busy，不会走指针捕获。必须 preventDefault，否则随后的 click
    // 会把焦点送回 tabindex=-1 的画布，按键被当成工具快捷键，中文输入法也无法上屏。
    e.preventDefault();
    void nextTick(() => textInput.value?.focus(e));
    return;
  }
  if (!capturedPointer) return;
  el.focus({ preventScroll: true });
  el.setPointerCapture(e.pointerId);
  captured = e.pointerId;
  crossDrag.start(e);
  attachWindowPointer();
  e.preventDefault();
}

function onPointerMove(e: PointerEvent) {
  if (captured === null) workspace.handleCanvasHover(toScreen(e));
}

let transformInput: ReturnType<typeof toInput> = null;
function onTransformModifier(e: KeyboardEvent) {
  if (
    captured === null ||
    !workspace.transformSession ||
    !transformInput ||
    e.repeat ||
    !['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)
  )
    return;
  workspace.handleCanvasPointer('move', captured, {
    ...transformInput,
    shift: e.shiftKey,
    alt: e.altKey,
    ctrl: e.ctrlKey || e.metaKey,
  });
}

function onCapturedPointerMove(e: PointerEvent) {
  if (captured !== e.pointerId || crossDrag.move(e)) return;
  const ev = toInput(e);
  if (workspace.transformSession) transformInput = ev;
  if (ev) workspace.handleCanvasPointer('move', e.pointerId, ev);
}

function onPointerEnd(e: PointerEvent) {
  if (captured !== e.pointerId) return;
  try {
    if (crossDrag.end(e)) return;
    const ev = toInput(e);
    if (ev) workspace.handleCanvasPointer('up', e.pointerId, ev);
  } finally {
    releaseCapture();
  }
}

function onPointerCancel(e: PointerEvent) {
  interruptPointer(e.pointerId);
}

function onLostPointerCapture(e: PointerEvent) {
  if (captured !== e.pointerId) return;
  if (e.buttons === 0) {
    // 松手时浏览器常先派发 lostpointercapture，再派发 pointerup。
    // 等一拍：若随后收到 pointerup 则正常提交，否则再按中断处理。
    pointerLossTimer ??= window.setTimeout(() => interruptPointer(e.pointerId));
    return;
  }
  if (crossDrag.isCrossingDocuments()) {
    interruptPointer(e.pointerId);
    return;
  }
  // 仍按着：窗口监听还能跟手。尝试重新捕获，失败也不中断拖动。
  const el = host.value;
  if (!el || recapturing) return;
  recapturing = true;
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    /* 继续用窗口监听跟手 */
  } finally {
    recapturing = false;
  }
}

function interruptPointer(id: number) {
  if (captured !== id || crossDrag.interrupt()) return;
  workspace.cancelCanvasPointer(id);
  releaseCapture();
}

function attachWindowPointer() {
  window.addEventListener('pointermove', onCapturedPointerMove, true);
  window.addEventListener('pointerup', onPointerEnd, true);
  window.addEventListener('pointercancel', onPointerCancel, true);
  window.addEventListener('keydown', onTransformModifier, true);
  window.addEventListener('keyup', onTransformModifier, true);
  window.addEventListener('keydown', crossDrag.onKey, true);
  window.addEventListener('keyup', crossDrag.onKey, true);
}

function detachWindowPointer() {
  window.removeEventListener('pointermove', onCapturedPointerMove, true);
  window.removeEventListener('pointerup', onPointerEnd, true);
  window.removeEventListener('pointercancel', onPointerCancel, true);
  window.removeEventListener('keydown', onTransformModifier, true);
  window.removeEventListener('keyup', onTransformModifier, true);
  window.removeEventListener('keydown', crossDrag.onKey, true);
  window.removeEventListener('keyup', crossDrag.onKey, true);
}

function releaseCapture() {
  const id = captured;
  captured = null;
  transformInput = null;
  window.clearTimeout(pointerLossTimer);
  pointerLossTimer = undefined;
  crossDrag.clear();
  detachWindowPointer();
  if (id !== null && host.value?.hasPointerCapture(id)) host.value.releasePointerCapture(id);
}

function onWindowBlur() {
  onGestureEnd();
  if (captured !== null) interruptPointer(captured);
  else workspace.handleCanvasHover(null);
}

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
  gestureScale = scale;
  const rect = host.value.getBoundingClientRect();
  workspace.zoomByFactor(ratio, { x: clientX - rect.left, y: clientY - rect.top });
}

function onGestureEnd() {
  gestureScale = null;
}

function startAnts() {
  stopAnts();
  antsTimer = window.setInterval(() => workspace.tickAnts(), ANTS_MS);
}

function stopAnts() {
  if (antsTimer) {
    clearInterval(antsTimer);
    antsTimer = 0;
  }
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
  window.addEventListener('blur', onWindowBlur);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('gesturestart', onGestureStart, { passive: false });
  el.addEventListener('gesturechange', onGestureChange, { passive: false });
  el.addEventListener('gestureend', onGestureEnd);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  resolution?.removeEventListener('change', measure);
  window.removeEventListener('resize', measure);
  window.removeEventListener('blur', onWindowBlur);
  workspace.cancelCanvasPointer();
  releaseCapture();
  stopAnts();
  host.value?.removeEventListener('wheel', onWheel);
  host.value?.removeEventListener('gesturestart', onGestureStart);
  host.value?.removeEventListener('gesturechange', onGestureChange);
  host.value?.removeEventListener('gestureend', onGestureEnd);
  if (raf) cancelAnimationFrame(raf);
});

watch([() => workspace.activeDocumentId, () => workspace.viewEpoch], schedulePaint);
watch(() => workspace.overlayEpoch, scheduleOverlay);
watch(
  () => workspace.activeDocumentId,
  (id) => {
    onGestureEnd();
    if (!crossDrag.keepsPointerFor(id)) releaseCapture();
  },
  { flush: 'sync' },
);
watch(
  () => workspace.activeSummary?.hasSelection,
  (on) => (on ? startAnts() : stopAnts()),
  { immediate: true },
);
</script>

<template>
  <section
    ref="host"
    class="canvas-host"
    :class="{ 'layer-drop-ready': dropReady }"
    tabindex="-1"
    :style="{ cursor: dropReady ? 'copy' : cursor }"
    :aria-label="S.canvas.region"
    @contextmenu.prevent
    @dblclick="onDoubleClick"
    @dragstart.prevent
    @dragover.prevent
    @drop.prevent
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @lostpointercapture.self="onLostPointerCapture"
    @pointerleave="workspace.handleCanvasHover(null)"
  >
    <canvas v-show="workspace.activeSummary" ref="screen" class="layer screen" />
    <canvas v-show="workspace.activeSummary" ref="overlay" class="layer overlay" />
    <TextEditor v-if="editor" ref="textInput" :editor="editor" @input="workspace.updateTextDraft" />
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

.layer-drop-ready::after {
  position: absolute;
  z-index: 1;
  inset: 0;
  border: 1px solid var(--ps-highlight);
  pointer-events: none;
  content: '';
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
