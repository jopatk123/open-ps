import { markRaw } from 'vue';
import type { Document } from '../document/Document';
import { hexToRgba, rgbToHex } from '../lib/color';
import { textSourceFromOptions } from '../tools/Tool';
import type { TextEditorSession, TextToolOptions } from '../tools/Tool';
import {
  beginTextStyleGesture,
  commitTextStyleHistory,
  resetTypography,
  restoreTextSnapshot,
  textToolOptionsFromSource,
  tryApplyTextSource,
  type TextStyleGesture,
} from './textStyleSession';
import type { DocumentId } from '../lib/id';
import { S } from './strings';
import { useShellStore } from './stores/shell';
import { useUiStore } from './stores/ui';

export interface TextStyleStore {
  textEditor: TextEditorSession | null;
  textStyleGesture: TextStyleGesture | null;
  documents: Map<DocumentId, Document>;
  activeDocument(): Document | undefined;
  bumpView(): void;
  commitTextStyleGesture(): void;
}

export function syncTextStyleFromActiveLayer(store: TextStyleStore): void {
  if (store.textEditor) return;
  const source = store.activeDocument()?.activeLayer?.text;
  if (!source) return;
  const shell = useShellStore();
  Object.assign(shell.toolOptions.text, textToolOptionsFromSource(source));
  shell.setForeground(rgbToHex(source.color));
}

export function patchTextStyle(
  store: TextStyleStore,
  patch: Partial<TextToolOptions>,
  gesture = false,
  color?: string,
): void {
  if (color) store.commitTextStyleGesture();
  Object.assign(useShellStore().toolOptions.text, patch);
  if (applyCurrentTextStyle(store, gesture, color) && color) useShellStore().setForeground(color);
}

export function resetCharacterStyle(store: TextStyleStore): void {
  patchTextStyle(store, resetTypography(useShellStore().toolOptions.text));
}

export function applyTextColor(store: TextStyleStore, hex: string): void {
  store.commitTextStyleGesture();
  if (applyCurrentTextStyle(store, false, hex)) useShellStore().setForeground(hex);
}

function applyCurrentTextStyle(store: TextStyleStore, gesture: boolean, color?: string): boolean {
  if (store.textEditor) {
    store.bumpView();
    return true;
  }
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer?.text) return true;
  if (layer.locked) return false;
  let session = store.textStyleGesture;
  if (!session || session.documentId !== doc.id || session.layerId !== layer.id) {
    store.commitTextStyleGesture();
    session = beginTextStyleGesture(doc, layer);
    if (!session) return false;
    store.textStyleGesture = markRaw(session);
  }
  session.pending = textSourceFromOptions(
    layer.text.content,
    useShellStore().toolOptions.text,
    color ? { ...hexToRgba(color), a: layer.text.color.a } : layer.text.color,
  );
  if (!gesture) return commitTextStyleGesture(store);
  if (!session.raf) session.raf = requestAnimationFrame(() => flushTextStyle(store));
  return true;
}

function flushTextStyle(store: TextStyleStore) {
  const session = store.textStyleGesture;
  if (!session) return;
  if (session.raf) cancelAnimationFrame(session.raf);
  session.raf = 0;
  const doc = store.documents.get(session.documentId);
  const layer = doc?.layerById(session.layerId);
  const pending = session.pending;
  session.pending = null;
  if (!doc || !layer) return;
  if (pending) {
    const result = tryApplyTextSource(doc, layer, pending, session);
    if (!result.ok) {
      store.textStyleGesture = null;
      restoreTextSnapshot(doc, layer, session.before);
      if (doc === store.activeDocument() && layer === doc.activeLayer && layer.text) {
        Object.assign(useShellStore().toolOptions.text, textToolOptionsFromSource(layer.text));
      }
      useUiStore().showToast(
        S.errors.layerSurfaceTooLarge(result.error.width, result.error.height),
      );
      return;
    }
  }
  return { doc, layer, session };
}

export function commitTextStyleGesture(store: TextStyleStore): boolean {
  if (!store.textStyleGesture) return true;
  const result = flushTextStyle(store);
  store.textStyleGesture = null;
  if (result) commitTextStyleHistory(result.doc, result.layer, result.session, S.history.editText);
  return !!result;
}
