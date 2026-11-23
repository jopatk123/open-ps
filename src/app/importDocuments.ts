import { markRaw } from 'vue';
import type { Document } from '../document/Document';
import { OPEN_FILE_ACCEPT as OPEN_ACCEPT, isPdfFile } from '../export/formats';
import { documentFromImageData, ImportImageError, importImageFile } from '../export/importImage';
import { loadPdfEngine } from '../export/loadPdfEngine';
import {
  clampPdfPpi,
  DEFAULT_PDF_PPI,
  MAX_PDF_PPI,
  MIN_PDF_PPI,
  pdfPageRasterSize,
} from '../export/pdfRaster';
import { S } from './strings';
import { useUiStore } from './stores/ui';

export const OPEN_FILE_ACCEPT = OPEN_ACCEPT;
export { clampPdfPpi, DEFAULT_PDF_PPI, MAX_PDF_PPI, MIN_PDF_PPI, pdfPageRasterSize };

export function importErrorMessage(err: unknown, fileName: string): string {
  if (err instanceof ImportImageError) {
    if (err.code === 'invalid-size') {
      return S.errors.imageTooLarge(err.width ?? 0, err.height ?? 0);
    }
    if (err.code === 'too-many-pixels') {
      return S.errors.tooManyPixels(err.width ?? 0, err.height ?? 0);
    }
    if (err.code === 'unsupported') return S.errors.unsupportedFile(fileName);
    if (err.code === 'decode') return S.errors.decodeFailed(fileName);
    if (err.code === 'encrypted') return S.errors.encryptedPdf(fileName);
    if (err.code === 'empty-pdf') return S.errors.emptyPdf(fileName);
  }
  return S.errors.decodeFailed(fileName);
}

export async function openImageFile(file: File, baseLayerName: string): Promise<Document> {
  return importImageFile(file, baseLayerName);
}

export function shouldOpenAsPdf(file: File): boolean {
  return isPdfFile(file);
}

export async function openPdfFile(
  file: File,
  baseLayerName: string,
  attach: (doc: Document) => void,
): Promise<number> {
  const ui = useUiStore();
  const abort = new AbortController();
  const pdf = await loadPdfEngine();
  const meta = await pdf.inspectPdf(file, abort.signal);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (count: number) => {
      if (settled) return;
      settled = true;
      resolve(count);
    };
    ui.beginPdfImport({
      ...meta,
      onCancel: () => {
        abort.abort();
        finish(0);
      },
      onConfirm: async (choice) => {
        try {
          const pages = await pdf.rasterizePdf(file, choice, {
            signal: abort.signal,
            onProgress: (value) => ui.setPdfImportWorking(true, value),
          });
          let scaled: { width: number; height: number } | null = null;
          for (const page of pages) {
            const doc = markRaw(documentFromImageData(page.name, page.image, baseLayerName));
            attach(doc);
            if (page.scaled) scaled = { width: page.image.width, height: page.image.height };
          }
          if (scaled) ui.showToast(S.errors.pdfScaled(scaled.width, scaled.height));
          finish(pages.length);
        } catch (err) {
          if (!(err instanceof ImportImageError) || err.code !== 'cancelled') {
            ui.showToast(importErrorMessage(err, file.name));
          }
          finish(0);
        }
      },
    });
  });
}
