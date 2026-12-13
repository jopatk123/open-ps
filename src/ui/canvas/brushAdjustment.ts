import { useShellStore } from '../../app/stores/shell';
export function startBrushAdjustment(e: PointerEvent, refresh: () => void) {
  const shell = useShellStore();
  if (!e.altKey || e.button !== 2 || !['brush', 'eraser', 'clone'].includes(shell.activeToolId))
    return false;
  const target = e.currentTarget as HTMLElement;
  const brush = shell.activeToolId === 'clone' ? shell.toolOptions.clone : shell.toolOptions.brush;
  const { size, hardness } = brush;
  const cleanup = new AbortController();
  const options = { signal: cleanup.signal };
  target.setPointerCapture(e.pointerId);
  shell.adjustingBrush = true;
  refresh();
  target.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId !== e.pointerId) return;
      shell.adjustBrush(
        Math.round(size + event.clientX - e.clientX) - brush.size,
        Math.round(hardness + e.clientY - event.clientY) - brush.hardness,
      );
      refresh();
    },
    options,
  );
  target.addEventListener(
    'lostpointercapture',
    () => {
      cleanup.abort();
      shell.adjustingBrush = false;
      refresh();
    },
    options,
  );
  e.preventDefault();
  return true;
}
