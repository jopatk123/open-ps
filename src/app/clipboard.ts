import {
  createSurface,
  drawOnto,
  readPixels,
  writePixels,
  type PixelBlock,
} from '../document/surface';
import { surfaceToBlob } from '../export/encode';
import type { DocumentId } from '../lib/id';
import type { Rect } from '../lib/geometry';

/** 内部剪贴板只保留最新一份像素快照。 */
export interface ClipboardSnapshot {
  pixels: PixelBlock;
  x: number;
  y: number;
  sourceDocumentId: DocumentId | null;
}

let snapshot: ClipboardSnapshot | null = null;

export function clipboardSnapshot(): ClipboardSnapshot | null {
  return snapshot;
}

export function clearClipboard(): void {
  snapshot = null;
}

export function setClipboardSnapshot(next: ClipboardSnapshot): void {
  snapshot = {
    pixels: clonePixels(next.pixels),
    x: next.x,
    y: next.y,
    sourceDocumentId: next.sourceDocumentId,
  };
}

export function clonePixels(block: PixelBlock): PixelBlock {
  return { data: new Uint8ClampedArray(block.data), width: block.width, height: block.height };
}

export function spriteFromSnapshot(s: ClipboardSnapshot): { rect: Rect; pixels: PixelBlock } {
  return {
    rect: { x: s.x, y: s.y, width: s.pixels.width, height: s.pixels.height },
    pixels: clonePixels(s.pixels),
  };
}

/** 同文档粘贴保持原位；跨文档或系统图片贴到当前可视区中心。 */
export function pasteOrigin(opts: {
  sameDocument: boolean;
  sourceX: number;
  sourceY: number;
  spriteW: number;
  spriteH: number;
  view: Rect;
}): { x: number; y: number } {
  if (opts.sameDocument) return { x: opts.sourceX, y: opts.sourceY };
  return {
    x: Math.round(opts.view.x + opts.view.width / 2 - opts.spriteW / 2),
    y: Math.round(opts.view.y + opts.view.height / 2 - opts.spriteH / 2),
  };
}

export function imageFileFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of data.items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  for (const file of data.files) {
    if (file.type.startsWith('image/')) return file;
  }
  return null;
}

export async function writePngToSystemClipboard(pixels: PixelBlock): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write) return;
  if (typeof ClipboardItem === 'undefined') return;
  try {
    const blob = await pixelBlockToPngBlob(pixels);
    if (!blob) return;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  } catch {
    // iframe / 权限策略下静默失败，内部剪贴板仍可用。
  }
}

export async function readImageFromSystemClipboard(): Promise<Blob | null> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.read) return null;
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) return await item.getType(type);
    }
  } catch {
    return null;
  }
  return null;
}

export async function pixelBlockFromBlob(blob: Blob): Promise<PixelBlock | null> {
  const source = await decodeBlob(blob);
  if (!source?.bitmap) {
    source?.close?.();
    return null;
  }
  try {
    const surface = createSurface(source.width, source.height);
    drawOnto(surface, source.bitmap);
    return readPixels(surface, { x: 0, y: 0, width: source.width, height: source.height });
  } catch {
    return null;
  } finally {
    source.close?.();
  }
}

async function pixelBlockToPngBlob(pixels: PixelBlock): Promise<Blob | null> {
  try {
    const surface = createSurface(pixels.width, pixels.height);
    writePixels(surface, pixels, 0, 0);
    return await surfaceToBlob(surface, 'image/png');
  } catch {
    return null;
  }
}

type Decoded = {
  width: number;
  height: number;
  bitmap?: CanvasImageSource;
  close?: () => void;
};

async function decodeBlob(blob: Blob): Promise<Decoded | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { width: bitmap.width, height: bitmap.height, bitmap, close: () => bitmap.close() };
    } catch {
      try {
        const bitmap = await createImageBitmap(blob);
        return { width: bitmap.width, height: bitmap.height, bitmap, close: () => bitmap.close() };
      } catch {
        // 再走 HTMLImageElement。
      }
    }
  }
  return loadHtmlImage(blob);
}

function loadHtmlImage(blob: Blob): Promise<Decoded | null> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight, bitmap: img });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}
