import {
  createSurface,
  drawOnto,
  readPixels,
  writePixels,
  type PixelBlock,
} from '../document/surface';
import { surfaceToBlob } from '../export/encode';
import { decodeImage, ImportImageError } from '../export/importImage';
import type { DocumentId } from '../lib/id';
import type { Rect } from '../lib/geometry';
import { validateDocumentSize } from '../lib/limits';

/** 内部剪贴板只保留最新一份像素快照。 */
export interface ClipboardSnapshot {
  pixels: PixelBlock;
  x: number;
  y: number;
  sourceDocumentId: DocumentId | null;
}

let snapshot: ClipboardSnapshot | null = null;
let systemSnapshot: ClipboardSnapshot | null = null;

export function clipboardSnapshot(): ClipboardSnapshot | null {
  return snapshot;
}

export function clearClipboard(): void {
  snapshot = null;
  systemSnapshot = null;
}

export function setClipboardSnapshot(next: ClipboardSnapshot): ClipboardSnapshot {
  snapshot = {
    pixels: clonePixels(next.pixels),
    x: next.x,
    y: next.y,
    sourceDocumentId: next.sourceDocumentId,
  };
  return snapshot;
}

export function clonePixels(block: PixelBlock): PixelBlock {
  return { data: new Uint8ClampedArray(block.data), width: block.width, height: block.height };
}

export function isPublishedClipboardImage(pixels: PixelBlock): boolean {
  // 浏览器可能重编码 PNG，使用解码后的像素比较。
  const published = systemSnapshot?.pixels;
  return (
    published?.width === pixels.width &&
    published.height === pixels.height &&
    pixels.data.every((channel, index) => channel === published.data[index])
  );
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

export async function writePngToSystemClipboard(source: ClipboardSnapshot): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write) return false;
  if (typeof ClipboardItem === 'undefined') return false;
  const png = pixelBlockToPngBlob(source.pixels);
  try {
    // 在当前用户手势中调用 write，编码完成后再提供 PNG。
    await Promise.all([navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]), png]);
    systemSnapshot = source;
    return true;
  } catch {
    void png.catch(() => {});
    return false;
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

export async function pixelBlockFromBlob(blob: Blob): Promise<PixelBlock> {
  const source = await decodeImage(blob);
  try {
    const error = validateDocumentSize(source.width, source.height);
    if (error) throw new ImportImageError(error, source.width, source.height);
    const surface = createSurface(source.width, source.height);
    drawOnto(surface, source.bitmap);
    return readPixels(surface, { x: 0, y: 0, width: source.width, height: source.height });
  } finally {
    source.close?.();
  }
}

async function pixelBlockToPngBlob(pixels: PixelBlock): Promise<Blob> {
  const surface = createSurface(pixels.width, pixels.height);
  writePixels(surface, pixels, 0, 0);
  return surfaceToBlob(surface, 'image/png');
}
