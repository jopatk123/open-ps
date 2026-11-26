import { markRaw } from 'vue';
import { createDocument } from '../document/createDocument';
import { Layer } from '../document/Layer';
import { extractLayerSprite } from '../document/ops/floatPixels';
import { insertLayerAboveCommand } from '../document/ops/insertLayer';
import { canEditLayerPixels } from '../document/ops/layerLock';
import { createSurface, writePixels, type PixelBlock } from '../document/surface';
import { ImportImageError } from '../export/importImage';
import type { Rect } from '../lib/geometry';
import { validateDocumentSize } from '../lib/limits';
import {
  clearClipboard,
  clipboardSnapshot,
  imageFileFromClipboard,
  isPublishedClipboardImage,
  pasteOrigin,
  pixelBlockFromBlob,
  readImageFromSystemClipboard,
  setClipboardSnapshot,
  writePngToSystemClipboard,
  type ClipboardSnapshot,
} from './clipboard';
import { erasePixels } from './selectionActions';
import { S } from './strings';
import { useUiStore } from './stores/ui';
import type { WorkspaceHost } from './workspaceHost';

export function copyActiveLayer(store: WorkspaceHost): void {
  store.commitTextStyleGesture();
  copyOrCut(store, false);
}

export function cutActiveLayer(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  if (!canEditLayerPixels(store.activeDocument()?.activeLayer)) return;
  const cut = () => copyOrCut(store, true);
  // 像素命令同时移除文字源，撤销剪切时一起恢复。
  if (store.confirmRasterization(cut, false)) cut();
}

function copyOrCut(store: WorkspaceHost, cut: boolean): void {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer) return;
  if (cut && !canEditLayerPixels(layer)) return;
  const sprite = extractLayerSprite(layer, doc.selection);
  if (!sprite) {
    useUiStore().showToast(S.errors.noPixelsInSelection);
    return;
  }
  const snap = setClipboardSnapshot({
    pixels: sprite.pixels,
    x: sprite.rect.x,
    y: sprite.rect.y,
    sourceDocumentId: doc.id,
  });
  if (cut) erasePixels(doc, doc.selection, S.history.cut);
  void writePngToSystemClipboard(snap);
}

export function duplicateSelectedPixels(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || !doc.selection) return;
  const sprite = extractLayerSprite(layer, doc.selection);
  if (!sprite) {
    useUiStore().showToast(S.errors.noPixelsInSelection);
    return;
  }
  addSpriteLayer(
    store,
    sprite.pixels,
    sprite.rect.x,
    sprite.rect.y,
    layer.name + S.layers.copySuffix,
    S.history.duplicateLayer,
    0,
  );
}

export function pasteFromEvent(store: WorkspaceHost, event: ClipboardEvent): Promise<void> {
  return pasteImage(store, imageFileFromClipboard(event.clipboardData));
}

export function paste(store: WorkspaceHost): Promise<void> {
  return pasteImage(store, readImageFromSystemClipboard());
}

export async function newFromClipboard(store: WorkspaceHost, name?: string): Promise<boolean> {
  const resolved = await readClipboardImage();
  if (!resolved) return false;
  createDocumentFromPixels(store, resolved.pixels, name);
  return true;
}

function createDocumentFromPixels(store: WorkspaceHost, pixels: PixelBlock, name?: string): void {
  const err = validateDocumentSize(pixels.width, pixels.height);
  if (err) {
    useUiStore().showToast(S.errors.layerSurfaceTooLarge(pixels.width, pixels.height));
    return;
  }
  openDocumentFromPixels(store, pixels, name);
}

async function pasteImage(
  store: WorkspaceHost,
  source: Blob | null | Promise<Blob | null>,
): Promise<void> {
  const target = store.activeDocumentId;
  const view = visibleView(store);
  try {
    const resolved = await resolveClipboardImage(source);
    if (target !== store.activeDocumentId) return;
    if (!resolved) {
      useUiStore().showToast(S.errors.clipboardEmpty);
      return;
    }
    pastePixels(store, resolved.pixels, view, resolved.source);
  } catch (error) {
    if (target !== store.activeDocumentId) return;
    useUiStore().showToast(clipboardErrorMessage(error));
  }
}

type ResolvedClipboard = { pixels: PixelBlock; source?: ClipboardSnapshot };

async function readClipboardImage(): Promise<ResolvedClipboard | null> {
  try {
    const resolved = await resolveClipboardImage(readImageFromSystemClipboard());
    if (!resolved) {
      useUiStore().showToast(S.errors.clipboardEmpty);
      return null;
    }
    return resolved;
  } catch (error) {
    useUiStore().showToast(clipboardErrorMessage(error));
    return null;
  }
}

async function resolveClipboardImage(
  source: Blob | null | Promise<Blob | null>,
): Promise<ResolvedClipboard | null> {
  const blob = await source;
  let pixels: PixelBlock | null = null;
  if (blob) pixels = await pixelBlockFromBlob(blob);
  if (pixels && !isPublishedClipboardImage(pixels)) return { pixels };
  const snap = clipboardSnapshot();
  return snap ? { pixels: snap.pixels, source: snap } : null;
}

function clipboardErrorMessage(error: unknown): string {
  return error instanceof ImportImageError &&
    error.width !== undefined &&
    error.height !== undefined
    ? S.errors.layerSurfaceTooLarge(error.width, error.height)
    : S.errors.clipboardDecodeFailed;
}

export function __resetClipboardForTests(): void {
  clearClipboard();
}

function pastePixels(
  store: WorkspaceHost,
  pixels: PixelBlock,
  view: Rect | null,
  source?: ClipboardSnapshot,
): void {
  const err = validateDocumentSize(pixels.width, pixels.height);
  if (err) {
    useUiStore().showToast(S.errors.layerSurfaceTooLarge(pixels.width, pixels.height));
    return;
  }
  const doc = store.activeDocument();
  if (!doc) {
    openDocumentFromPixels(store, pixels);
    return;
  }
  const origin = pasteOrigin({
    sameDocument: source?.sourceDocumentId === doc.id,
    sourceX: source?.x ?? 0,
    sourceY: source?.y ?? 0,
    spriteW: pixels.width,
    spriteH: pixels.height,
    view: view ?? { x: 0, y: 0, width: doc.width, height: doc.height },
  });
  addSpriteLayer(
    store,
    pixels,
    origin.x,
    origin.y,
    S.layers.layerName(doc.nextLayerNumber),
    S.history.paste,
    1,
  );
}

function addSpriteLayer(
  store: WorkspaceHost,
  pixels: PixelBlock,
  x: number,
  y: number,
  name: string,
  label: string,
  numberDelta: number,
): void {
  const doc = store.activeDocument();
  if (!doc) return;
  store.commitLayerOpacity();
  const layer = new Layer({
    name,
    width: pixels.width,
    height: pixels.height,
    x,
    y,
  });
  writePixels(layer.surface, pixels, 0, 0);
  doc.execute(insertLayerAboveCommand(doc, { layer, numberDelta, label }));
}

export async function peekClipboardSize(): Promise<{ width: number; height: number } | null> {
  const resolved = await readClipboardImage();
  return resolved ? { width: resolved.pixels.width, height: resolved.pixels.height } : null;
}

function openDocumentFromPixels(store: WorkspaceHost, pixels: PixelBlock, name?: string): void {
  const trimmed = name?.trim() || store.suggestedUntitledName;
  const surface = createSurface(pixels.width, pixels.height);
  writePixels(surface, pixels, 0, 0);
  const doc = markRaw(
    createDocument({
      name: trimmed,
      width: pixels.width,
      height: pixels.height,
      baseLayerName: S.layers.background,
      nextLayerNumber: 1,
      surface,
    }),
  );
  store.attachDocument(doc);
  if (trimmed === S.tabs.untitled(store.nextUntitled) || !name?.trim()) {
    store.nextUntitled += 1;
  }
}

function visibleView(store: WorkspaceHost): Rect | null {
  return store.activeView()?.viewport.visibleDocRect() ?? null;
}
