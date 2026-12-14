<script setup lang="ts">
import { computed, ref, watchEffect, onMounted } from 'vue';
import type { TextEditorCss } from '../../app/textStyleSession';
import { S } from '../../app/strings';
import { textPreview } from '../../app/textPreview';
const props = defineProps<{ editor: TextEditorCss }>();
const emit = defineEmits<{ input: [value: string] }>();
const editorEl = ref<HTMLTextAreaElement | null>(null);
const preview = ref<HTMLCanvasElement | null>(null);
const composing = ref(false);
const editorOffset = { left: '0%', center: '-50%', right: '-100%' };
const layout = computed(() => textPreview(props.editor.source));
const origin = computed(() => layout.value?.origin ?? { x: 0, y: 0 });
watchEffect(
  () => {
    if (preview.value) layout.value?.paint(preview.value);
  },
  { flush: 'post' },
);

function onEditorInput(e: Event) {
  if (e.target instanceof HTMLTextAreaElement) emit('input', e.target.value);
}
let drag: { id: number; start: number } | null = null;
function caret(e: PointerEvent) {
  const rect = preview.value!.getBoundingClientRect();
  const { zoom } = props.editor;
  return layout.value!.caret({
    x: (e.clientX - rect.left) / zoom,
    y: (e.clientY - rect.top) / zoom,
  });
}
function focus(e?: PointerEvent) {
  const el = editorEl.value;
  if (!el) return;
  el.focus({ preventScroll: true });
  if (!e || !layout.value || !preview.value || !props.editor.content) return;
  const start = caret(e);
  el.setSelectionRange(start, start);
  if (e.buttons === 1) {
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, start };
  }
}
function move(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId || !layout.value || !preview.value) return;
  const end = caret(e),
    start = drag.start;
  editorEl.value?.setSelectionRange(
    Math.min(start, end),
    Math.max(start, end),
    start > end ? 'backward' : 'forward',
  );
}
onMounted(() => focus());
defineExpose({ focus });
</script>
<template>
  <canvas
    v-if="layout"
    v-show="!composing"
    ref="preview"
    class="text-preview"
    aria-hidden="true"
    :style="{
      left: editor.left + origin.x * editor.zoom + 'px',
      top: editor.top + origin.y * editor.zoom + 'px',
      transform: 'scale(' + editor.zoom + ')',
    }"
  />
  <div
    class="text-editor-box"
    :style="{
      left: `${editor.left}px`,
      top: `${editor.top}px`,
      transform: `translateX(${editorOffset[editor.align]}) scale(${editor.zoom * editor.scaleX}, ${editor.zoom * editor.scaleY})`,
      transformOrigin: `${editor.align} top`,
      fontFamily: editor.fontFamily,
      fontSize: `${editor.fontSize}px`,
      lineHeight: `${editor.lineHeight}px`,
      '--text-line-inset': `${editor.lineInset}px`,
      letterSpacing: `${editor.letterSpacing}px`,
      fontWeight: editor.fontWeight,
      fontStyle: editor.fontStyle,
      textTransform: editor.textTransform,
      textDecoration: editor.textDecoration,
      color: editor.color,
      '--caret': editor.color,
      width: layout ? layout.innerWidth / editor.scaleX + 'px' : undefined,
      textAlign: editor.align,
    }"
    @pointerdown.stop
  >
    <span class="text-editor-measure" aria-hidden="true">{{ `${editor.content}\u200b` }}</span>
    <textarea
      ref="editorEl"
      class="text-editor"
      :value="editor.content"
      :aria-label="S.canvas.textEditor"
      wrap="off"
      :class="{ previewing: !!layout && !composing }"
      spellcheck="false"
      @compositionstart="composing = true"
      @compositionend="composing = false"
      @pointermove="move"
      @lostpointercapture="drag = null"
      @pointerup="drag = null"
      @pointercancel="drag = null"
      @input="onEditorInput"
    />
  </div>
</template>
<style scoped>
.text-preview {
  position: absolute;
  z-index: 2;
  pointer-events: none;
  transform-origin: top left;
}
.text-editor.previewing {
  color: transparent;
  caret-color: var(--caret);
}
.text-editor.previewing::selection {
  background: rgba(70, 140, 255, 0.45);
  color: transparent;
}
.text-editor-box {
  position: absolute;
  z-index: 2;
  min-width: 1em;
  width: max-content;
  outline: 1px dashed #000;
  white-space: pre;
  overflow: visible;
}

.text-editor-measure {
  display: block;
  padding-block: var(--text-line-inset);
  visibility: hidden;
}

.text-editor {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: var(--text-line-inset) 0;
  border: 0;
  outline: none;
  background: transparent;

  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-decoration: inherit;
  text-transform: inherit;
  text-align: inherit;
  caret-color: currentColor;
  white-space: pre;
  overflow: visible;
  resize: none;
}
</style>
