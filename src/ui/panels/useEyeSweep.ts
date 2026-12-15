import { ref, type Ref } from 'vue';
import { sweepVisibility } from '../../app/layerVisibility';
import { useWorkspaceStore } from '../../app/stores/workspace';

export function useEyeSweep(list: Ref<HTMLElement | null>) {
  const workspace = useWorkspaceStore();
  const sweep = ref<{ start: number; end: number; visible: boolean; pointer: number } | null>(null);
  function begin(e: PointerEvent, index: number, visible: boolean) {
    if (e.button !== 0 || e.altKey || sweep.value) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    sweep.value = { start: index, end: index, visible: !visible, pointer: e.pointerId };
  }
  function move(e: PointerEvent) {
    const state = sweep.value;
    if (!state || state.pointer !== e.pointerId) return;
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-row-id]');
    if (list.value && row && row.parentElement === list.value)
      state.end = Array.from(list.value.children).indexOf(row);
  }
  function preview(index: number) {
    const state = sweep.value;
    if (
      state &&
      state.start !== state.end &&
      index >= Math.min(state.start, state.end) &&
      index <= Math.max(state.start, state.end)
    )
      return state.visible;
  }
  function finish(e: PointerEvent) {
    const state = sweep.value;
    if (!state || state.pointer !== e.pointerId) return;
    const ids = Array.from(list.value?.children ?? []).flatMap((row, i) =>
      preview(i) === undefined ? [] : [row.getAttribute('data-row-id')!],
    );
    sweep.value = null;
    if (!ids.length) return;
    e.currentTarget?.addEventListener('click', suppress, { capture: true, once: true });
    function suppress(event: Event) {
      event.stopImmediatePropagation();
    }
    const button = e.currentTarget;
    setTimeout(() => button?.removeEventListener('click', suppress, true), 0);
    sweepVisibility(workspace, ids, state.visible);
  }
  return {
    begin,
    move,
    finish,
    preview,
    cancel: () => {
      sweep.value = null;
    },
  };
}
