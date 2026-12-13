import { markRaw } from 'vue';
import type { Document } from '../document/Document';
import { OPEN_FILE_ACCEPT as OPEN_ACCEPT, isOpsFile, isPdfFile } from '../export/formats';
import { documentFromImageData, ImportImageError, importImageFile } from '../export/importImage';
import { importOpsFile } from '../export/importOps';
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
    if (err.code === 'pdf-engine') return S.errors.pdfEngineFailed(fileName);
    if (err.code === 'pdf-decode') return S.errors.pdfDecodeFailed(fileName);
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

export function shouldOpenAsOps(file: File): boolean {
  return isOpsFile(file);
}

export async function openOpsFile(file: File): Promise<Document> {
  return importOpsFile(file);
}

const pdfImports = new WeakMap<ReturnType<typeof useUiStore>, Promise<number>>();

export async function openPdfFile(
  file: File,
  baseLayerName: string,
  attach: (doc: Document) => void,
): Promise<number> {
  const ui = useUiStore();
  const previous = pdfImports.get(ui);
  const run = () => runPdfImport(ui, file, baseLayerName, attach);
  const pending = previous ? previous.then(run, run) : run();
  pdfImports.set(ui, pending);
  try {
    return await pending;
  } finally {
    if (pdfImports.get(ui) === pending) pdfImports.delete(ui);
  }
}

async function runPdfImport(
  ui: ReturnType<typeof useUiStore>,
  file: File,
  baseLayerName: string,
  attach: (doc: Document) => void,
): Promise<number> {
  const abort = new AbortController();
  const pdf = await loadPdfEngine().catch(() => {
    throw new ImportImageError('pdf-engine');
  });
  const session = await pdf.openPdfSession(file);
  try {
    return await new Promise<number>((resolve) => {
      let working = false;
      const finish = (count: number) => {
        ui.clearPdfImport();
        resolve(count);
      };
      ui.beginPdfImport({
        ...session.meta,
        onCancel: () => {
          if (abort.signal.aborted) return;
          abort.abort();
          if (!working) finish(0);
        },
        onConfirm: async (choice) => {
          if (working || abort.signal.aborted) return;
          working = true;
          ui.setPdfImportWorking(true);
          try {
            const documents: Document[] = [];
            let scaled: { width: number; height: number } | undefined;
            await session.rasterize(choice, {
              signal: abort.signal,
              onPage: (page) => {
                if (abort.signal.aborted) return;
                documents.push(
                  markRaw(
                    documentFromImageData(page.name, page.image, baseLayerName, page.resolution),
                  ),
                );
                if (page.scaled) scaled = { width: page.image.width, height: page.image.height };
              },
              onProgress: (value) => ui.setPdfImportWorking(true, value),
            });
            if (abort.signal.aborted) {
              finish(0);
              return;
            }
            for (const doc of documents) attach(doc);
            if (scaled) ui.showToast(S.errors.pdfScaled(scaled.width, scaled.height));
            finish(documents.length);
          } catch {
            if (!abort.signal.aborted) ui.showToast(S.errors.pdfRenderFailed(file.name));
            finish(0);
          }
        },
      });
    });
  } finally {
    await session.destroy();
  }
}
