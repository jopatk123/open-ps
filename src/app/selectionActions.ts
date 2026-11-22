import { morphSelection } from '../filters/morphology';
import type { RGBA } from '../lib/color';
import type { Document } from '../document/Document';
import { SetSelectionCommand } from '../document/history/commands/SetSelectionCommand';
import { clearPaint, createPixelEdit, fillColorPaint } from '../document/ops/pixelEdit';
import type { Selection } from '../document/Selection';
import { S } from './strings';

export function commitSelection(doc: Document, next: Selection | null, label: string): boolean {
  const after = next && !next.isEmpty() ? next : null;
  if ((doc.selection === null && after === null) || doc.selection?.equals(after) === true) {
    return false;
  }
  if (after === null && doc.selection === null) return false;
  doc.execute(new SetSelectionCommand({ before: doc.selection, after, label }));
  return true;
}

export function deselect(doc: Document): boolean {
  return commitSelection(doc, null, S.history.deselect);
}

export function invertSelection(doc: Document): boolean {
  if (!doc.selection) return false;
  return commitSelection(doc, doc.selection.invert(), S.history.invert);
}

export function modifySelection(doc: Document, op: 'expand' | 'contract', px: number): boolean {
  if (!doc.selection) return false;
  const next = morphSelection(doc.selection, op, px);
  return commitSelection(doc, next, op === 'expand' ? S.history.expand : S.history.contract);
}

export function clearSelectedPixels(doc: Document): boolean {
  if (!doc.selection) return false;
  const cmd = createPixelEdit(doc, {
    selection: doc.selection,
    label: S.history.clear,
    paint: clearPaint,
  });
  if (!cmd) return false;
  doc.execute(cmd);
  return true;
}

export function fillWithColor(doc: Document, color: RGBA): boolean {
  const cmd = createPixelEdit(doc, {
    selection: doc.selection,
    label: S.history.fill,
    paint: fillColorPaint(color),
  });
  if (!cmd) return false;
  doc.execute(cmd);
  return true;
}
