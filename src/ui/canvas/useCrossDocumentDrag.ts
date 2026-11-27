import { ref, watch, type Ref } from 'vue';
import {
  commitLayerDrop,
  copyMoveDrag,
  locateLayerDrop,
  type CrossDocumentDrag,
} from '../../app/crossDocumentDrag';
import { useShellStore } from '../../app/stores/shell';
import { useUiStore } from '../../app/stores/ui';
import { useWorkspaceStore } from '../../app/stores/workspace';
import type { Point } from '../../lib/geometry';
import type { DocumentId } from '../../lib/id';

const TAB_HOVER_MS = 450;

export function useCrossDocumentDrag(
  host: Ref<HTMLElement | null>,
  schedulePaint: () => void,
  releasePointer: () => void,
) {
  const workspace = useWorkspaceStore();
  const shell = useShellStore();
  const ui = useUiStore();
  const dropReady = ref(false);
  let pointer: number | null = null;
  let drag: CrossDocumentDrag | null = null;
  let hover: HTMLElement | null = null;
  let timer: number | undefined;
  let switchingTo: DocumentId | null = null;
  let point: Point | null = null;
  let shift = false;

  function moveDrag(id: number) {
    const ctx = workspace.makeToolContext();
    return ctx ? workspace.toolManager.moveDrag(id, ctx) : null;
  }

  function start(e: PointerEvent) {
    if (moveDrag(e.pointerId)) pointer = e.pointerId;
  }

  function elementAt(client: Point) {
    return host.value?.ownerDocument.elementFromPoint(client.x, client.y);
  }

  function tabAt(client: Point) {
    return elementAt(client)?.closest<HTMLElement>('[data-document-tab]') ?? null;
  }

  function clearHover() {
    window.clearTimeout(timer);
    timer = undefined;
    hover?.removeAttribute('data-layer-drag-hover');
    hover = null;
  }

  function clear() {
    const hadPreview = drag !== null;
    clearHover();
    pointer = null;
    drag = null;
    point = null;
    dropReady.value = false;
    if (hadPreview) schedulePaint();
  }

  function cancel() {
    workspace.cancelCanvasPointer();
    releasePointer();
  }

  function switchTab() {
    const tab = hover;
    const id = tab?.dataset.documentTab;
    clearHover();
    if (!id || pointer === null || !point || tabAt(point) !== tab || ui.isModalOpen) return;
    if (id === workspace.activeDocumentId || !workspace.documentOf(id)) return;
    if (!drag) {
      const source = workspace.activeDocument();
      const payload = moveDrag(pointer);
      if (!source || !payload) return;
      drag = copyMoveDrag(source, payload);
      if (!drag) {
        cancel();
        return;
      }
    }
    // 普通切页会清掉源工具。接力切页只保留画布宿主持有的指针捕获。
    switchingTo = id;
    try {
      workspace.activateTab(id);
    } finally {
      switchingTo = null;
    }
    updatePreview();
  }

  function preview() {
    const el = host.value;
    const view = workspace.activeView();
    if (!el || !point || !drag || !view || !el.contains(elementAt(point) ?? null)) return;
    if (
      workspace.documentOf(drag.source.id) !== drag.source ||
      drag.source.history.revision !== drag.revision
    )
      return;
    const rect = el.getBoundingClientRect();
    const drop = locateLayerDrop(
      drag,
      view,
      { x: point.x - rect.left, y: point.y - rect.top },
      shift,
    );
    if (drop) return { drag, drop };
  }

  function updatePreview() {
    if (!drag) return;
    dropReady.value = !!preview();
    schedulePaint();
  }

  function track(e: PointerEvent) {
    const client = { x: e.clientX, y: e.clientY };
    point = client;
    shift = e.shiftKey;
    return client;
  }

  function move(e: PointerEvent): boolean {
    if (pointer !== e.pointerId) return false;
    const tab = tabAt(track(e));
    const next = tab?.dataset.documentTab === workspace.activeDocumentId ? null : tab;
    if (next !== hover) {
      clearHover();
      if (next) {
        hover = next;
        next.setAttribute('data-layer-drag-hover', '');
        timer = window.setTimeout(switchTab, TAB_HOVER_MS);
      }
    }
    updatePreview();
    return drag !== null || tab !== null;
  }

  function end(e: PointerEvent): boolean {
    if (pointer !== e.pointerId) return false;
    const client = track(e);
    if (!drag && !tabAt(client)) return false;
    const doc = workspace.activeDocument();
    const result = preview();
    clear();
    if (doc && result) {
      commitLayerDrop(result.drag, doc, result.drop);
      if (result.drag.group) workspace.selectGroup(result.drag.group.id);
      else workspace.replaceSummary(doc.id);
    } else {
      workspace.cancelCanvasPointer();
    }
    return true;
  }

  function interrupt(): boolean {
    if (!drag && !hover) return false;
    cancel();
    return true;
  }

  function onKey(e: KeyboardEvent) {
    if (pointer === null) return;
    if (e.code === 'Escape' && e.type === 'keydown') {
      e.preventDefault();
      e.stopImmediatePropagation();
      cancel();
    } else if (drag && e.key === 'Shift') {
      shift = e.shiftKey;
      updatePreview();
    }
  }

  watch(
    [() => shell.activeToolId, () => ui.isModalOpen],
    () => {
      if (pointer !== null && (drag || hover)) cancel();
    },
    { flush: 'sync' },
  );

  return {
    start,
    move,
    end,
    clear,
    interrupt,
    preview,
    onKey,
    dropReady,
    keepsPointerFor: (id: DocumentId) => switchingTo === id,
  };
}
