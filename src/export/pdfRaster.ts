import { MAX_PIXELS, MAX_SIDE, validateDocumentSize } from '../lib/limits';
import { ImportImageError } from './importImage';

export const DEFAULT_PDF_PPI = 150;
export const MIN_PDF_PPI = 36;
export const MAX_PDF_PPI = 1200;

export function clampPdfPpi(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PDF_PPI;
  return Math.max(MIN_PDF_PPI, Math.min(MAX_PDF_PPI, Math.round(value)));
}

export function rawPdfPixelSize(
  widthPt: number,
  heightPt: number,
  ppi: number,
): { width: number; height: number } {
  const scale = clampPdfPpi(ppi) / 72;
  return {
    width: Math.max(1, widthPt * scale),
    height: Math.max(1, heightPt * scale),
  };
}

export function fitRasterSize(
  rawWidth: number,
  rawHeight: number,
): { width: number; height: number; scaled: boolean } {
  if (
    !Number.isFinite(rawWidth) ||
    !Number.isFinite(rawHeight) ||
    rawWidth <= 0 ||
    rawHeight <= 0
  ) {
    return { width: 1, height: 1, scaled: true };
  }
  const idealW = Math.max(1, Math.round(rawWidth));
  const idealH = Math.max(1, Math.round(rawHeight));
  if (!validateDocumentSize(idealW, idealH)) {
    return { width: idealW, height: idealH, scaled: false };
  }
  let scale = 1;
  const side = Math.max(rawWidth, rawHeight);
  if (side > MAX_SIDE) scale = Math.min(scale, MAX_SIDE / side);
  const area = rawWidth * rawHeight;
  if (area * scale * scale > MAX_PIXELS) scale = Math.min(scale, Math.sqrt(MAX_PIXELS / area));
  let width = Math.max(1, Math.round(rawWidth * scale));
  let height = Math.max(1, Math.round(rawHeight * scale));
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    const again = Math.min(
      MAX_SIDE / width,
      MAX_SIDE / height,
      Math.sqrt(MAX_PIXELS / (width * height)),
    );
    width = Math.max(1, Math.floor(width * again));
    height = Math.max(1, Math.floor(height * again));
  }
  return { width, height, scaled: true };
}

export function pdfPageRasterSize(
  widthPt: number,
  heightPt: number,
  ppi: number,
): { width: number; height: number; scaled: boolean } {
  const raw = rawPdfPixelSize(widthPt, heightPt, ppi);
  return fitRasterSize(raw.width, raw.height);
}

export function mapPdfjsError(err: unknown): ImportImageError {
  if (err instanceof ImportImageError) return err;
  const name = err instanceof Error ? err.name : '';
  if (name === 'PasswordException') return new ImportImageError('encrypted');
  if (name === 'AbortException') return new ImportImageError('cancelled');
  return new ImportImageError('decode');
}

export function pdfPageDocumentName(
  stem: string,
  pageIndex: number,
  pageCount: number,
  allPages: boolean,
): string {
  if (!allPages || pageCount <= 1 || pageIndex === 0) return stem;
  return `${stem}-p${pageIndex + 1}`;
}
