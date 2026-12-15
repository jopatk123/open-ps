import { readPixels } from '../document/surface';
import type { Layer } from '../document/Layer';
import { morphSelection } from '../filters/morphology';
import { featherSelection } from '../filters/feather';
import type { RGBA } from '../lib/color';
import type { Document } from '../document/Document';
import { SetSelectionCommand } from '../document/history/commands/SetSelectionCommand';
import { clearPaint, createPixelEdit, fillColorPaint } from '../document/ops/pixelEdit';
import { Selection } from '../document/Selection';
import { getActivePinia } from 'pinia';
import { S } from './strings';
import { useUiStore } from './stores/ui';

export function commitSelection(doc: Document, next: Selection | null, label: string): boolean {
  const after = next && !next.isEmpty() ? next : null;
  if ((doc.selection === null && after === null) || doc.selection?.equals(after) === true) {
    return false;
  }
  doc.execute(new SetSelectionCommand({ before: doc.selection, after, label }));
  if (after && !after.hasVisibleOutline() && getActivePinia()) {
    useUiStore().showToast(S.errors.selectionOutlineHidden);
  }
  return true;
}

export function selectAll(doc: Document): boolean {
  return commitSelection(
    doc,
    Selection.fromRect(doc.width, doc.height, { x: 0, y: 0, width: doc.width, height: doc.height }),
    S.history.select,
  );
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

export function featherCurrentSelection(doc: Document, radiusPx: number): boolean {
  if (!doc.selection) return false;
  return commitSelection(doc, featherSelection(doc.selection, radiusPx), S.history.feather);
}

export function clearSelectedPixels(doc: Document): boolean {
  const selection = doc.selection;
  return selection ? erasePixels(doc, selection, S.history.clear) : false;
}

export function erasePixels(doc: Document, selection: Selection | null, label: string): boolean {
  if (selection && selection.isEmpty()) return false;
  const cmd = createPixelEdit(doc, {
    selection,
    label,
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

export function loadLayerAlpha(doc: Document, layer: Layer) {
  if (layer.adjustment) return;
  const x = Math.round(layer.x),
    y = Math.round(layer.y);
  const left = Math.max(0, x),
    top = Math.max(0, y);
  const width = Math.min(doc.width, x + layer.surface.width) - left;
  const height = Math.min(doc.height, y + layer.surface.height) - top;
  if (width <= 0 || height <= 0) return deselect(doc);
  const mask = new Uint8Array(doc.width * doc.height);
  const { data } = readPixels(layer.surface, { x: left - x, y: top - y, width, height });
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++)
      mask[(top + row) * doc.width + left + col] = data[(row * width + col) * 4 + 3]!;
  }
  return commitSelection(doc, Selection.fromMask(doc.width, doc.height, mask), S.history.select);
}
