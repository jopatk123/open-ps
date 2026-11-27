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
  /** 实际栅格化分辨率；超限缩小后低于所选 PPI，保持页面物理尺寸不变。 */
  resolution: number;
};

let workerReady = false;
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
    return table;
  })().catch((err: unknown) => {
    binariesPromise = null;
    throw err;
  });
  return binariesPromise;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ImportImageError('cancelled');
}

async function withPdfDocument<T>(
  file: File,
  signal: AbortSignal | undefined,
  run: (pdf: PDFDocumentProxy) => Promise<T>,
): Promise<T> {
  ensureWorker();
  throwIfAborted(signal);
  const buffer = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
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
  let abort: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new ImportImageError('cancelled'));
    signal?.addEventListener('abort', abort, { once: true });
  });
  try {
    const pdf = await Promise.race([task.promise, cancelled]);
    throwIfAborted(signal);
    return await Promise.race([run(pdf), cancelled]);
  } catch (err) {
    throw mapPdfjsError(err);
  } finally {
    if (abort) signal?.removeEventListener('abort', abort);
    await task.destroy();
  }
}

export async function inspectPdf(file: File, signal?: AbortSignal): Promise<PdfInspect> {
  return withPdfDocument(file, signal, async (pdf) => {
    if (pdf.numPages < 1) throw new ImportImageError('empty-pdf');
    const pages: PdfPageInfo[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      throwIfAborted(signal);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      pages.push({ widthPt: viewport.width, heightPt: viewport.height });
    }
    return {
      fileName: documentNameFromFileName(file.name),
      pageCount: pdf.numPages,
      pages,
    };
  });
}

async function rasterizePage(
  page: PDFPageProxy,
  ppi: number,
  signal?: AbortSignal,
): Promise<{ image: ImageData; scaled: boolean; resolution: number }> {
  const base = page.getViewport({ scale: 1 });
  const fitted = pdfPageRasterSize(base.width, base.height, ppi);
  const viewport = page.getViewport({ scale: fitted.width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = fitted.width;
  canvas.height = fitted.height;
  try {
    const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
    if (!ctx) throw new ImportImageError('decode');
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
    throwIfAborted(signal);
    return {
      image: ctx.getImageData(0, 0, fitted.width, fitted.height),
      scaled: fitted.scaled,
      resolution: (fitted.width / base.width) * 72,
    };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function rasterizePdf(
  file: File,
  choice: PdfImportChoice,
  opts: {
    signal?: AbortSignal;
    onPage: (page: PdfRasterPage) => void;
    onProgress?: (value: number) => void;
  },
): Promise<void> {
  return withPdfDocument(file, opts.signal, async (pdf) => {
    if (pdf.numPages < 1) throw new ImportImageError('empty-pdf');
    const stem = documentNameFromFileName(file.name);
    const indices = choice.allPages
      ? Array.from({ length: pdf.numPages }, (_, i) => i)
      : [Math.max(0, Math.min(pdf.numPages - 1, Math.round(choice.page) - 1))];
    for (let i = 0; i < indices.length; i++) {
      throwIfAborted(opts.signal);
      const pageIndex = indices[i]!;
      const page = await pdf.getPage(pageIndex + 1);
      throwIfAborted(opts.signal);
      const raster = await rasterizePage(page, choice.ppi, opts.signal);
      throwIfAborted(opts.signal);
      page.cleanup();
      opts.onPage({
        name: pdfPageDocumentName(stem, pageIndex, pdf.numPages, choice.allPages),
        image: raster.image,
        scaled: raster.scaled,
        resolution: raster.resolution,
      });
      opts.onProgress?.((i + 1) / indices.length);
    }
  });
}
