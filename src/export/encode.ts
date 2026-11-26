import { compositeLayers } from '../document/ops/compositeLayers';
import type { Document } from '../document/Document';
import { createSurface, drawOnto, fillSurface, type Surface } from '../document/surface';
import { RGBA_WHITE } from '../lib/color';
import { encodeJpegAsPdf } from './encodePdf';
import { encodeOpsBlob } from './encodeOps';
import { encoderQuality, EXPORT_MIME, flattenOnWhite, type ExportFormat } from './formats';

export class EncodeError extends Error {
  constructor(message = 'encode') {
    super(message);
    this.name = 'EncodeError';
  }
}

/** 合成可见图层；JPEG / PDF 先铺白底再叠结果，避免透明区域发黑。 */
export function flattenDocument(doc: Document, format: ExportFormat): Surface {
  const bounds = { x: 0, y: 0, width: doc.width, height: doc.height };
  const rgba = createSurface(doc.width, doc.height);
  compositeLayers(doc.layers, rgba, bounds, { groups: doc.groups });
  if (!flattenOnWhite(format)) return rgba;
  const jpeg = createSurface(doc.width, doc.height);
  fillSurface(jpeg, RGBA_WHITE);
  drawOnto(jpeg, rgba);
  return jpeg;
}

export async function encodeDocument(
  doc: Document,
  opts: { format: ExportFormat; quality: number },
): Promise<Blob> {
  if (opts.format === 'ops') return encodeOpsBlob(doc);
  const surface = flattenDocument(doc, opts.format);
  if (opts.format === 'pdf') {
    const jpeg = await surfaceToBlob(surface, 'image/jpeg', encoderQuality(opts.quality));
    if (jpeg.type !== 'image/jpeg') throw new EncodeError();
    return encodeJpegAsPdf(jpeg, surface.width, surface.height);
  }
  const type = EXPORT_MIME[opts.format];
  const quality = opts.format === 'png' ? undefined : encoderQuality(opts.quality);
  const blob = await surfaceToBlob(surface, type, quality);
  // 不支持的格式可能被浏览器静默替换成 PNG。
  if (blob.type !== type) throw new EncodeError();
  return blob;
}

export async function surfaceToBlob(
  surface: Surface,
  type: string,
  quality?: number,
): Promise<Blob> {
  if ('convertToBlob' in surface && typeof surface.convertToBlob === 'function') {
    try {
      return await surface.convertToBlob(quality === undefined ? { type } : { type, quality });
    } catch {
      throw new EncodeError();
    }
  }
  if (typeof HTMLCanvasElement !== 'undefined' && surface instanceof HTMLCanvasElement) {
    return canvasToBlob(surface, type, quality);
  }
  throw new EncodeError();
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new EncodeError());
      },
      type,
      quality,
    );
  });
}
