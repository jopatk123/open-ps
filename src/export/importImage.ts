import { createDocument, validateDocumentSize } from '../document/createDocument';
import type { Document } from '../document/Document';
import { createSurface, drawOnto, writePixels, type Surface } from '../document/surface';
import { documentNameFromFileName, isSupportedImageFile } from './formats';
import { readImageResolution } from './imageResolution';

export type ImportErrorCode =
  | 'unsupported'
  | 'decode'
  | 'invalid-size'
  | 'too-many-pixels'
  | 'encrypted'
  | 'empty-pdf'
  | 'cancelled';

export class ImportImageError extends Error {
  readonly code: ImportErrorCode;
  readonly width?: number;
  readonly height?: number;

  constructor(code: ImportErrorCode, width?: number, height?: number) {
    super(code);
    this.name = 'ImportImageError';
    this.code = code;
    this.width = width;
    this.height = height;
  }
}

export function documentFromImageData(
  name: string,
  image: ImageData,
  baseLayerName: string,
  resolution?: number,
): Document {
  const { width, height } = image;
  const err = validateDocumentSize(width, height);
  if (err === 'invalid-size') throw new ImportImageError('invalid-size', width, height);
  if (err === 'too-many-pixels') throw new ImportImageError('too-many-pixels', width, height);
  const surface = createSurface(width, height);
  writePixels(surface, image, 0, 0);
  return createOpenedDocument({ name, width, height, surface, baseLayerName, resolution });
}

/** 分辨率元数据都在文件开头（PNG 的 IDAT 之前、JPEG 的 APP0）。 */
const RESOLUTION_HEADER_BYTES = 64 * 1024;

export async function importImageFile(file: File, baseLayerName: string): Promise<Document> {
  if (!isSupportedImageFile(file)) throw new ImportImageError('unsupported');
  const name = documentNameFromFileName(file.name);
  const resolution = await readFileResolution(file);
  const source = await decodeImage(file);
  try {
    const width = source.width;
    const height = source.height;
    const err = validateDocumentSize(width, height);
    if (err === 'invalid-size') throw new ImportImageError('invalid-size', width, height);
    if (err === 'too-many-pixels') throw new ImportImageError('too-many-pixels', width, height);
    const surface = createSurface(width, height);
    drawOnto(surface, source.bitmap);
    return createOpenedDocument({ name, width, height, surface, baseLayerName, resolution });
  } finally {
    source.close?.();
  }
}

async function readFileResolution(file: Blob): Promise<number | undefined> {
  try {
    const head = await file.slice(0, RESOLUTION_HEADER_BYTES).arrayBuffer();
    return readImageResolution(new Uint8Array(head)) ?? undefined;
  } catch {
    return undefined;
  }
}

function createOpenedDocument(opts: {
  name: string;
  width: number;
  height: number;
  surface: Surface;
  baseLayerName: string;
  resolution?: number;
}): Document {
  return createDocument({ ...opts, nextLayerNumber: 1 });
}

type DecodedImage = {
  width: number;
  height: number;
  bitmap: CanvasImageSource;
  close?: () => void;
};

export async function decodeImage(blob: Blob): Promise<DecodedImage> {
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

function loadHtmlImage(blob: Blob): Promise<DecodedImage> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    return Promise.reject(new ImportImageError('decode'));
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight, bitmap: img });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ImportImageError('decode'));
    };
    img.src = url;
  });
}
