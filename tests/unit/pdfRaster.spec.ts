import { describe, expect, it } from 'vitest';
import {
  isOpsFile,
  isPdfFile,
  isSupportedImageFile,
  isSupportedOpenFile,
} from '../../src/export/formats';
import {
  clampPdfPpi,
  DEFAULT_PDF_PPI,
  fitRasterSize,
  pdfPageDocumentName,
  pdfPageRasterSize,
} from '../../src/export/pdfRaster';
import { ImportImageError } from '../../src/export/importImage';
import { mapPdfjsError } from '../../src/export/pdfRaster';

describe('PDF 栅格尺寸', () => {
  it('按 PPI 换算点到像素，并识别 PDF 打开格式', () => {
    expect(isPdfFile({ name: 'a.PDF', type: '' })).toBe(true);
    expect(isPdfFile({ name: 'a.bin', type: 'application/pdf' })).toBe(true);
    expect(isSupportedImageFile({ name: 'a.pdf', type: '' })).toBe(false);
    expect(isSupportedOpenFile({ name: 'a.pdf', type: '' })).toBe(true);
    expect(isOpsFile({ name: '工程.OPS', type: '' })).toBe(true);
    expect(isSupportedOpenFile({ name: '工程.ops', type: '' })).toBe(true);
    expect(isSupportedImageFile({ name: '工程.ops', type: '' })).toBe(false);
    expect(clampPdfPpi(Number.NaN)).toBe(DEFAULT_PDF_PPI);
    expect(clampPdfPpi(10)).toBe(36);
    expect(clampPdfPpi(9999)).toBe(1200);
    expect(pdfPageRasterSize(72, 36, 72)).toMatchObject({ width: 72, height: 36, scaled: false });
    expect(pdfPageRasterSize(72, 72, 150)).toMatchObject({
      width: 150,
      height: 150,
      scaled: false,
    });
    expect(pdfPageDocumentName('海报', 0, 3, true)).toBe('海报');
    expect(pdfPageDocumentName('海报', 1, 3, true)).toBe('海报-p2');
    expect(pdfPageDocumentName('海报', 4, 10, false)).toBe('海报');
  });

  it('超边长或总像素时等比缩小到文档上限内', () => {
    const side = fitRasterSize(20000, 100);
    expect(side.width).toBe(8192);
    expect(side.height).toBe(41);
    expect(side.scaled).toBe(true);
    const area = fitRasterSize(8000, 8001);
    expect(area.width * area.height).toBeLessThanOrEqual(64_000_000);
    expect(area.scaled).toBe(true);
    expect(validateWithinLimits(area.width, area.height)).toBe(true);
  });

  it('按页长边计算实际分辨率，避免极窄页面的短边取整放大误差', () => {
    expect(pdfPageRasterSize(0.25, 72, 150)).toEqual({
      width: 1,
      height: 150,
      scaled: false,
      resolution: 150,
    });
    expect(pdfPageRasterSize(0.25, 16384, 72)).toEqual({
      width: 1,
      height: 8192,
      scaled: true,
      resolution: 36,
    });
    expect(pdfPageRasterSize(0.25, 1_000_000, 72).resolution).toBe(1);
  });

  it('把 PDF.js 的密码错误映射为 encrypted', () => {
    const err = new Error('Need password');
    err.name = 'PasswordException';
    const mapped = mapPdfjsError(err);
    expect(mapped).toBeInstanceOf(ImportImageError);
    expect(mapped.code).toBe('encrypted');
    expect(mapPdfjsError(new ImportImageError('empty-pdf')).code).toBe('empty-pdf');
  });
});

function validateWithinLimits(width: number, height: number): boolean {
  return width <= 8192 && height <= 8192 && width * height <= 64_000_000;
}
