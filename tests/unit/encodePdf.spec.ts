import { describe, expect, it } from 'vitest';
import { encodeJpegAsPdf, encodeJpegBytesAsPdf } from '../../src/export/encodePdf';

function jpegPayload(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[length - 1] = 0xd9;
  for (let i = 3; i < length - 1; i++) bytes[i] = i & 0xff;
  return bytes;
}

function indexOf(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

describe('encodeJpegAsPdf', () => {
  it('写成带 DCT JPEG 的单页 PDF，MediaBox 等于画布尺寸', async () => {
    const jpeg = jpegPayload(64);
    const pdf = encodeJpegBytesAsPdf(jpeg, 32, 48);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('/MediaBox [0 0 32 48]');
    expect(text).toContain('/Width 32');
    expect(text).toContain('/Height 48');
    expect(indexOf(pdf, jpeg)).toBeGreaterThan(0);
    expect(text).toMatch(/startxref\n\d+\n%%EOF\n$/);

    const a4 = new TextDecoder('latin1').decode(encodeJpegBytesAsPdf(jpeg, 2480, 3508, 300));
    expect(a4).toContain('/MediaBox [0 0 595.2 841.92]');
    expect(a4).toContain('/Width 2480');
    expect(a4).toContain('595.2 0 0 841.92 0 0 cm');
    expect(() => encodeJpegBytesAsPdf(jpeg, 8, 8, 0)).toThrow(RangeError);

    const jpegCopy = new ArrayBuffer(jpeg.byteLength);
    new Uint8Array(jpegCopy).set(jpeg);
    const blob = await encodeJpegAsPdf(new Blob([jpegCopy], { type: 'image/jpeg' }), 8, 8);
    expect(blob.type).toBe('application/pdf');
    expect(new Uint8Array(await blob.arrayBuffer()).subarray(0, 5)).toEqual(
      Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]),
    );
  });

  it('Blob 路径只读 JPEG 文件头，生成结果与字节路径一致', async () => {
    const bytes = jpegPayload(65536);
    const jpeg = new Blob([Uint8Array.from(bytes)]);
    jpeg.arrayBuffer = () => {
      throw new Error('不应整份读取 JPEG');
    };
    const pdf = await encodeJpegAsPdf(jpeg, 2480, 3508, 300);
    expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(
      encodeJpegBytesAsPdf(bytes, 2480, 3508, 300),
    );
    await expect(encodeJpegAsPdf(new Blob(['PNG']), 1, 1)).rejects.toThrow(TypeError);
  });

  it('内嵌 JPEG 越大，PDF 越大', () => {
    const small = encodeJpegBytesAsPdf(jpegPayload(80), 16, 16);
    const large = encodeJpegBytesAsPdf(jpegPayload(800), 16, 16);
    expect(large.length).toBeGreaterThan(small.length);
  });

  it('拒绝非 JPEG 或非法页面尺寸', () => {
    expect(() => encodeJpegBytesAsPdf(new Uint8Array([0x00, 0x01]), 1, 1)).toThrow(TypeError);
    expect(() => encodeJpegBytesAsPdf(jpegPayload(8), 0, 10)).toThrow(RangeError);
    expect(() => encodeJpegBytesAsPdf(jpegPayload(8), 1.5, 10)).toThrow(RangeError);
  });
});
