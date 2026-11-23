import { markRaw } from 'vue';
import { createDocument } from '../document/createDocument';
import { AddLayerCommand } from '../document/history/commands/AddLayerCommand';
import { Layer } from '../document/Layer';
import { extractLayerSprite } from '../document/ops/floatPixels';
import { createSurface, writePixels, type PixelBlock } from '../document/surface';
import type { Rect } from '../lib/geometry';
import { validateDocumentSize } from '../lib/limits';
import {
  clearClipboard,
  clipboardSnapshot,
  imageFileFromClipboard,
  pasteOrigin,
  pixelBlockFromBlob,
  readImageFromSystemClipboard,
  setClipboardSnapshot,
  spriteFromSnapshot,
  writePngToSystemClipboard,
} from './clipboard';
import { erasePixels } from './selectionActions';
import { S } from './strings';
import { useUiStore } from './stores/ui';
import type { WorkspaceHost } from './workspaceHost';

export function copyActiveLayer(store: WorkspaceHost): boolean {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer) return false;
  const sprite = extractLayerSprite(layer, doc.selection);
  if (!sprite) {
    useUiStore().showToast(S.errors.noPixelsInSelection);
    return false;
  }
  setClipboardSnapshot({
    pixels: sprite.pixels,
    x: sprite.rect.x,
    y: sprite.rect.y,
    sourceDocumentId: doc.id,
  });
  void writePngToSystemClipboard(sprite.pixels);
  return true;
}

export function cutActiveLayer(store: WorkspaceHost): void {
  const run = () => {
    if (!copyActiveLayer(store)) return;
    const doc = store.activeDocument();
    if (!doc) return;
    erasePixels(doc, doc.selection, S.history.cut);
  };
  if (!store.ensureRasterized(run)) return;
  run();
}

export function duplicateLayerViaCopy(store: WorkspaceHost): boolean {
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || !doc.selection) return false;
  const sprite = extractLayerSprite(layer, doc.selection);
  if (!sprite) {
    useUiStore().showToast(S.errors.noPixelsInSelection);
    return true;
  }
  return addSpriteLayer(
    store,
    sprite.pixels,
    sprite.rect.x,
    sprite.rect.y,
    layer.name + S.layers.copySuffix,
    S.history.duplicateLayer,
    0,
  );
}

export async function pasteFromEvent(store: WorkspaceHost, event: ClipboardEvent): Promise<void> {
  const file = imageFileFromClipboard(event.clipboardData);
  if (file) {
    const pixels = await pixelBlockFromBlob(file);
    if (pixels) {
      pastePixels(store, pixels);
      return;
    }
  }
  pasteInternal(store);
}

export async function paste(store: WorkspaceHost): Promise<void> {
  const blob = await readImageFromSystemClipboard();
  if (blob) {
    const pixels = await pixelBlockFromBlob(blob);
    if (pixels) {
      pastePixels(store, pixels);
      return;
    }
  }
  pasteInternal(store);
}

export function pasteInternal(store: WorkspaceHost): void {
  const snap = clipboardSnapshot();
  if (!snap) {
    useUiStore().showToast(S.errors.clipboardEmpty);
    return;
  }
  const sprite = spriteFromSnapshot(snap);
  const doc = store.activeDocument();
  const view = visibleView(store) ?? fallbackView(doc, sprite.pixels);
  const origin = pasteOrigin({
    sameDocument: !!doc && snap.sourceDocumentId === doc.id,
    sourceX: sprite.rect.x,
    sourceY: sprite.rect.y,
    spriteW: sprite.pixels.width,
    spriteH: sprite.pixels.height,
    view,
  });
  pastePixels(store, sprite.pixels, { x: origin.x, y: origin.y });
}

export function __resetClipboardForTests(): void {
  clearClipboard();
}

function pastePixels(
  store: WorkspaceHost,
  pixels: PixelBlock,
  opts: { x?: number; y?: number } = {},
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
  const origin =
    opts.x !== undefined && opts.y !== undefined
      ? { x: opts.x, y: opts.y }
      : pasteOrigin({
          sameDocument: false,
          sourceX: 0,
          sourceY: 0,
          spriteW: pixels.width,
          spriteH: pixels.height,
          view: visibleView(store) ?? fallbackView(doc, pixels),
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
): boolean {
  const doc = store.activeDocument();
  if (!doc) return false;
  store.commitLayerOpacity();
  const layer = new Layer({
    name,
    width: pixels.width,
    height: pixels.height,
    x,
    y,
  });
  writePixels(layer.surface, pixels, 0, 0);
  const at = doc.layerIndex(doc.activeLayerId);
  doc.execute(
    new AddLayerCommand({
      layer,
      index: at + 1,
      prevActiveId: doc.activeLayerId,
      numberDelta,
      label,
    }),
  );
  return true;
}

function openDocumentFromPixels(store: WorkspaceHost, pixels: PixelBlock): void {
  const surface = createSurface(pixels.width, pixels.height);
  writePixels(surface, pixels, 0, 0);
  const doc = markRaw(
    createDocument({
      name: store.suggestedUntitledName,
      width: pixels.width,
      height: pixels.height,
      baseLayerName: S.layers.background,
      nextLayerNumber: 1,
      surface,
    }),
  );
  store.attachDocument(doc);
  store.nextUntitled += 1;
}

function visibleView(store: WorkspaceHost): Rect | null {
  return store.activeView()?.viewport.visibleDocRect() ?? null;
}

function fallbackView(
  doc: { width: number; height: number } | undefined,
  pixels: PixelBlock,
): Rect {
  return {
    x: 0,
    y: 0,
    width: doc?.width ?? pixels.width,
    height: doc?.height ?? pixels.height,
  };
}
