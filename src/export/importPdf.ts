import { AnnotationMode, getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { documentNameFromFileName } from './formats';
import { ImportImageError } from './importImage';
import { mapPdfjsError, pdfPageDocumentName, pdfPageRasterSize } from './pdfRaster';
import type { PdfImportChoice, PdfInspect, PdfPageInfo } from './pdfTypes';

export type { PdfImportChoice, PdfInspect, PdfPageInfo } from './pdfTypes';

export type PdfRasterPage = {
  name: string;
  image: ImageData;
  scaled: boolean;
};

let workerReady = false;
let binaries: Record<string, Uint8Array> | null = null;
let binariesPromise: Promise<Record<string, Uint8Array>> | null = null;

class PackedBinaryDataFactory {
  constructor(_urls: { cMapUrl?: string; standardFontDataUrl?: string; wasmUrl?: string }) {}

  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const table = await loadBinaries();
    const data = table[`${kind}/${filename}`];
    if (!data) throw new Error(`Unable to load PDF.js data: ${kind}/${filename}`);
    return data;
  }
}

function ensureWorker(): void {
  if (workerReady) return;
  GlobalWorkerOptions.workerSrc = workerSrc;
  workerReady = true;
}

function binariesUrl(): string {
  return new URL('pdfjs/binaries.json', document.baseURI).href;
}

async function loadBinaries(): Promise<Record<string, Uint8Array>> {
  if (binaries) return binaries;
  binariesPromise ??= (async () => {
    const res = await fetch(binariesUrl());
    if (!res.ok) throw new ImportImageError('decode');
    const json = (await res.json()) as Record<string, string>;
    const table: Record<string, Uint8Array> = {};
    for (const [key, b64] of Object.entries(json)) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      table[key] = bytes;
    }
    binaries = table;
    return table;
  })();
  return binariesPromise;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ImportImageError('cancelled');
}

async function loadPdfDocument(file: File, signal?: AbortSignal): Promise<PDFDocumentProxy> {
  ensureWorker();
  throwIfAborted(signal);
  const buffer = new Uint8Array(await file.arrayBuffer());
  const task = getDocument({
    data: buffer,
    password: '',
    cMapUrl: 'packed://cmaps/',
    cMapPacked: true,
    standardFontDataUrl: 'packed://fonts/',
    wasmUrl: 'packed://wasm/',
    useWorkerFetch: false,
    BinaryDataFactory: PackedBinaryDataFactory,
    disableAutoFetch: true,
    stopAtErrors: false,
    verbosity: 0,
  });
  const abort = () => {
    void task.destroy();
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    return await task.promise;
  } catch (err) {
    throw mapPdfjsError(err);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

async function pageSize(page: PDFPageProxy): Promise<PdfPageInfo> {
  const viewport = page.getViewport({ scale: 1 });
  return { widthPt: viewport.width, heightPt: viewport.height };
}

export async function inspectPdf(file: File, signal?: AbortSignal): Promise<PdfInspect> {
  const pdf = await loadPdfDocument(file, signal);
  try {
    throwIfAborted(signal);
    if (pdf.numPages < 1) throw new ImportImageError('empty-pdf');
    const pages: PdfPageInfo[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      throwIfAborted(signal);
      const page = await pdf.getPage(i);
      pages.push(await pageSize(page));
    }
    return {
      fileName: documentNameFromFileName(file.name),
      pageCount: pdf.numPages,
      pages,
    };
  } catch (err) {
    throw mapPdfjsError(err);
  } finally {
    await pdf.cleanup();
  }
}

async function rasterizePage(
  page: PDFPageProxy,
  ppi: number,
  antialias: boolean,
): Promise<{ image: ImageData; scaled: boolean }> {
  const base = page.getViewport({ scale: 1 });
  const fitted = pdfPageRasterSize(base.width, base.height, ppi);
  const viewport = page.getViewport({ scale: fitted.width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = fitted.width;
  canvas.height = fitted.height;
  const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
  if (!ctx) throw new ImportImageError('decode');
  ctx.imageSmoothingEnabled = antialias;
  const sx = fitted.width / viewport.width;
  const sy = fitted.height / viewport.height;
  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
    transform: sx === 1 && sy === 1 ? undefined : [sx, 0, 0, sy, 0, 0],
    annotationMode: AnnotationMode.DISABLE,
    intent: 'display',
  }).promise;
  return { image: ctx.getImageData(0, 0, fitted.width, fitted.height), scaled: fitted.scaled };
}

export async function rasterizePdf(
  file: File,
  choice: PdfImportChoice,
  opts: { signal?: AbortSignal; onProgress?: (value: number) => void } = {},
): Promise<PdfRasterPage[]> {
  const pdf = await loadPdfDocument(file, opts.signal);
  try {
    throwIfAborted(opts.signal);
    if (pdf.numPages < 1) throw new ImportImageError('empty-pdf');
    const stem = documentNameFromFileName(file.name);
    const indices = choice.allPages
      ? Array.from({ length: pdf.numPages }, (_, i) => i)
      : [Math.max(0, Math.min(pdf.numPages - 1, Math.round(choice.page) - 1))];
    const result: PdfRasterPage[] = [];
    for (let i = 0; i < indices.length; i++) {
      throwIfAborted(opts.signal);
      const pageIndex = indices[i]!;
      const page = await pdf.getPage(pageIndex + 1);
      const raster = await rasterizePage(page, choice.ppi, choice.antialias);
      result.push({
        name: pdfPageDocumentName(stem, pageIndex, pdf.numPages, choice.allPages),
        image: raster.image,
        scaled: raster.scaled,
      });
      opts.onProgress?.((i + 1) / indices.length);
    }
    return result;
  } catch (err) {
    throw mapPdfjsError(err);
  } finally {
    await pdf.cleanup();
  }
}
