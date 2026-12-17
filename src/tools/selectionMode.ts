import type { Selection, SelectionMode } from '../document/Selection';
import type { MarqueeMode, ToolPointerEvent } from './Tool';

export function optionMode(mode: MarqueeMode): SelectionMode {
  return mode === 'new' ? 'replace' : mode;
}

type Modifiers = Pick<ToolPointerEvent, 'shift' | 'alt'>;
export function modeFromPointer(e: Modifiers, fallback: SelectionMode): SelectionMode {
  if (e.shift && e.alt) return 'intersect';
  if (e.shift) return 'add';
  if (e.alt) return 'subtract';
  return fallback;
}

export function pointerSelectionMode(e: Modifiers, fallback: MarqueeMode): SelectionMode {
  return e.shift || e.alt ? modeFromPointer(e, optionMode(fallback)) : optionMode(fallback);
}

export function combineSelection(
  current: Selection | null,
  next: Selection,
  mode: SelectionMode,
): Selection | null {
  if (current) return current.combine(next, mode);
  if (mode === 'subtract' || mode === 'intersect') return null;
  return next;
}
