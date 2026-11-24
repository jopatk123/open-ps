// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { isSoftwareCanvas, readPixels, SoftwareCanvas } from '../../src/document/surface';
import { encodeDocument, flattenDocument } from '../../src/export/encode';
import {
  documentNameFromFileName,
  encoderQuality,
  exportFileName,
  isSupportedImageFile,
} from '../../src/export/formats';
import { documentFromImageData, ImportImageError } from '../../src/export/importImage';
import { formatByteSize } from '../../src/lib/format';

function pixels(width: number, height: number, fill: [number, number, number, number]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return { data, width, height } as ImageData;
}

describe('打开与导出', () => {
  it('PDF 编码期间画布尺寸改变时仍使用原始合成尺寸', async () => {
    const doc = createDocument({
      name: 't',
      width: 32,
      height: 48,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
    vi.stubGlobal(
      'OffscreenCanvas',
      class extends SoftwareCanvas {
        convertToBlob(): Promise<Blob> {
          return Promise.resolve(jpeg);
        }
      },
    );
    try {
      const encoding = encodeDocument(doc, { format: 'pdf', quality: 90 });
      doc.setSize(64, 96);
      const pdf = await (await encoding).text();
      expect(pdf).toContain('/MediaBox [0 0 32 48]');
      expect(pdf).toContain('/Width 32 /Height 48');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('从文件名取文档名，并识别支持的图片格式', () => {
    expect(documentNameFromFileName('/tmp/假期.JPEG')).toBe('假期');
    expect(documentNameFromFileName('dot.png')).toBe('dot');
    expect(documentNameFromFileName('.gitignore')).toBe('.gitignore');
    expect(isSupportedImageFile({ name: 'a.PNG', type: '' })).toBe(true);
    expect(isSupportedImageFile({ name: 'a.txt', type: 'text/plain' })).toBe(false);
    expect(isSupportedImageFile({ name: 'a', type: 'image/webp' })).toBe(true);
    expect(exportFileName('海报.png', 'jpeg')).toBe('海报.jpg');
    expect(exportFileName('海报.pdf', 'pdf')).toBe('海报.pdf');
    expect(exportFileName('海报.ops', 'ops')).toBe('海报.ops');
    expect(exportFileName('  ', 'png')).toBe('export.png');
    expect(encoderQuality(90)).toBe(0.9);
    expect(encoderQuality(0)).toBe(0.01);
    expect(formatByteSize(800, { unknown: '—', bytes: '字节' })).toBe('800 字节');
    expect(formatByteSize(2048, { unknown: '—', bytes: '字节' })).toBe('2.0 KB');
    expect(formatByteSize(2 * 1024 * 1024, { unknown: '—', bytes: '字节' })).toBe('2.00 MB');
    expect(formatByteSize(-1, { unknown: '—', bytes: '字节' })).toBe('—');
  });

  it('像素文档按尺寸上限拒绝，合法图片成为干净的背景图层', () => {
    expect(() => documentFromImageData('huge', pixels(0, 10, [0, 0, 0, 0]), '背景')).toThrow(
      ImportImageError,
    );
    try {
      documentFromImageData('huge', pixels(8193, 10, [0, 0, 0, 0]), '背景');
    } catch (err) {
      expect(err).toBeInstanceOf(ImportImageError);
      expect((err as ImportImageError).code).toBe('invalid-size');
      expect((err as ImportImageError).width).toBe(8193);
    }
    try {
      documentFromImageData(
        'huge',
        { data: new Uint8ClampedArray(4), width: 8000, height: 8001 } as ImageData,
        '背景',
      );
    } catch (err) {
      expect(err).toBeInstanceOf(ImportImageError);
      expect((err as ImportImageError).code).toBe('too-many-pixels');
    }

    const doc = documentFromImageData('假期', pixels(2, 2, [10, 20, 30, 255]), '背景');
    expect(doc.name).toBe('假期');
    expect(doc.dirty).toBe(false);
    expect(doc.layers[0]?.name).toBe('背景');
    expect([
      ...readPixels(doc.layers[0]!.surface, { x: 0, y: 0, width: 1, height: 1 }).data,
    ]).toEqual([10, 20, 30, 255]);
  });

  it('JPEG 与 PDF 合成先铺白底，PNG 保留透明；Node 下不能转 Blob', async () => {
    const layer = new Layer({
      name: '背景',
      width: 2,
      height: 2,
      fill: { r: 255, g: 0, b: 0, a: 128 },
    });
    const doc = createDocument({
      name: 't',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    doc.layers.splice(0, 1, layer);

    const png = flattenDocument(doc, 'png');
    expect(isSoftwareCanvas(png)).toBe(true);
    expect(readPixels(png, { x: 0, y: 0, width: 1, height: 1 }).data[3]).toBe(128);

    const jpeg = flattenDocument(doc, 'jpeg');
    const px = readPixels(jpeg, { x: 0, y: 0, width: 1, height: 1 }).data;
    expect(px[0]).toBeGreaterThan(200);
    expect(px[3]).toBe(255);

    const pdf = flattenDocument(doc, 'pdf');
    expect(readPixels(pdf, { x: 0, y: 0, width: 1, height: 1 }).data[3]).toBe(255);

    await expect(encodeDocument(doc, { format: 'png', quality: 90 })).rejects.toMatchObject({
      name: 'EncodeError',
    });
  });
});
