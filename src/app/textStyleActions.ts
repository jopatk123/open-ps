import type { Document } from '../document/Document';
import type { Layer, TextSource } from '../document/Layer';
import { hexToRgba, rgbToHex } from '../lib/color';
import type { TextEditorSession, TextToolOptions } from '../tools/Tool';
import {
  beginTextStyleGesture,
  commitOpenTextStyleGesture,
  resetTypography,
  revertFailedTextStyle,
  textSourceFromOptions,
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
  previewTextStyle(doc: Document, layer: Layer, source: TextSource, gesture: boolean): void;
  applyCurrentTextStyle(gesture: boolean): void;
}

export function syncTextStyleFromActiveLayer(store: TextStyleStore): void {
  if (store.textEditor) return;
  const layer = store.activeDocument()?.activeLayer;
  if (!layer?.text) return;
  const shell = useShellStore();
  Object.assign(shell.toolOptions.text, textToolOptionsFromSource(layer.text));
  shell.setForeground(rgbToHex(layer.text.color));
}

export function patchTextStyle(
  store: TextStyleStore,
  patch: Partial<TextToolOptions>,
  gesture = false,
): void {
  Object.assign(useShellStore().toolOptions.text, patch);
  applyCurrentTextStyle(store, gesture);
}

export function resetCharacterStyle(store: TextStyleStore): void {
  const shell = useShellStore();
  Object.assign(shell.toolOptions.text, resetTypography(shell.toolOptions.text));
  applyCurrentTextStyle(store, false);
}

export function applyForeground(store: TextStyleStore, hex: string): void {
  useShellStore().setForeground(hex);
  applyCurrentTextStyle(store, false);
}

export function applyCurrentTextStyle(store: TextStyleStore, gesture: boolean): void {
  if (store.textEditor) {
    store.bumpView();
    return;
  }
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer?.text) return;
  const shell = useShellStore();
  const source = textSourceFromOptions(layer.text.content, shell.toolOptions.text, {
    ...hexToRgba(shell.foregroundColor),
    a: layer.text.color.a,
  });
  previewTextStyle(store, doc, layer, source, gesture);
  if (!gesture) store.commitTextStyleGesture();
}

export function previewTextStyle(
  store: TextStyleStore,
  doc: Document,
  layer: Layer,
  source: TextSource,
  gesture: boolean,
): void {
  let session = store.textStyleGesture;
  if (!session || session.documentId !== doc.id || session.layerId !== layer.id) {
    store.commitTextStyleGesture();
    session = beginTextStyleGesture(doc, layer);
    if (!session) return;
    store.textStyleGesture = session;
  }
  const paint = () => {
    const current = store.textStyleGesture;
    if (!current || current.documentId !== doc.id || current.layerId !== layer.id) return;
    current.raf = 0;
    const pending = current.pending ?? source;
    current.pending = null;
    const result = tryApplyTextSource(doc, layer, pending, current.anchor);
    if (!result.ok) {
      const rolled = revertFailedTextStyle(doc, layer, current, pending);
      if (rolled) {
        const shell = useShellStore();
        Object.assign(shell.toolOptions.text, rolled);
        if (current.before.text) shell.setForeground(rgbToHex(current.before.text.color));
      }
      store.textStyleGesture = null;
      useUiStore().showToast(
        S.errors.layerSurfaceTooLarge(result.error.width, result.error.height),
      );
    }
    store.bumpView();
  };
  session.pending = source;
  if (!gesture) {
    if (session.raf) cancelAnimationFrame(session.raf);
    session.raf = 0;
    paint();
    return;
  }
  if (!session.raf) session.raf = requestAnimationFrame(paint);
}

export function commitTextStyleGesture(store: TextStyleStore): void {
  const session = store.textStyleGesture;
  if (!session) return;
  const result = commitOpenTextStyleGesture(session, store.documents, S.history.editText);
  store.textStyleGesture = result.gesture;
  if (result.toast) {
    useUiStore().showToast(S.errors.layerSurfaceTooLarge(result.toast.width, result.toast.height));
  }
  store.bumpView();
}
