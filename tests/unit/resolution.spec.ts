// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  readImageResolution,
  readJpegResolution,
  setJpegResolution,
  setPngResolution,
} from '../../src/export/imageResolution';
import { toArrayBuffer } from '../../src/export/bytes';
import { decodePng, encodePng, pngChunk } from '../../src/export/png';
import {
  a4FitResolution,
  a4PixelSize,
  isValidResolution,
  lengthToPx,
  MAX_RESOLUTION,
  MIN_RESOLUTION,
  pxToLength,
} from '../../src/lib/units';

function rounded(size: { width: number; height: number }) {
  return [Math.round(size.width), Math.round(size.height)];
}

describe('长度单位换算', () => {
  it('厘米、毫米与像素互换', () => {
    expect(lengthToPx(2.54, 'cm', 300)).toBeCloseTo(300);
    expect(lengthToPx(25.4, 'mm', 72)).toBeCloseTo(72);
    expect(pxToLength(300, 'cm', 300)).toBeCloseTo(2.54);
    expect(pxToLength(lengthToPx(210, 'mm', 150), 'mm', 150)).toBeCloseTo(210);
    expect(lengthToPx(123, 'px', 300)).toBe(123);
  });

  it('分辨率限定在 1–9999 像素/英寸', () => {
    expect(isValidResolution(72)).toBe(true);
    expect(isValidResolution(0.5)).toBe(false);
    expect(isValidResolution(10000)).toBe(false);
    expect(isValidResolution(Number.NaN)).toBe(false);
    expect(isValidResolution(null)).toBe(false);
  });
});

describe('A4 纸大小', () => {
  it('按分辨率换算，方向跟随原图', () => {
    expect(rounded(a4PixelSize(100, 200, 72, false))).toEqual([595, 842]);
    expect(rounded(a4PixelSize(100, 200, 300, false))).toEqual([2480, 3508]);
    expect(rounded(a4PixelSize(400, 200, 300, false))).toEqual([3508, 2480]);
  });

  it('锁定长宽比时等比放入 A4', () => {
    const square = a4PixelSize(1000, 1000, 300, true);
    expect(rounded(square)).toEqual([2480, 2480]);
    const wide = a4PixelSize(2000, 500, 72, true);
    expect(rounded(wide)).toEqual([842, 210]);
    expect(rounded(a4PixelSize(8192, 1, 72, true))).toEqual([842, 1]);
  });

  it('像素不变时求出放入 A4 的分辨率', () => {
    expect(a4FitResolution(2480, 3508)).toBeCloseTo(300, 0);
    // 正方形图像受短边限制。
    expect(a4FitResolution(827, 827)).toBeCloseTo(100, 0);
    expect(a4FitResolution(1, 1)).toBe(1);
  });
});

describe('导出文件中的分辨率元数据', () => {
  it('PNG 写入 pHYs 后仍可解码，并替换旧值', async () => {
    const png = await encodePng({ width: 1, height: 1, data: new Uint8ClampedArray(4) });
    const read = (bytes: Uint8Array) => readImageResolution(new Blob([toArrayBuffer(bytes)]));
    expect(await read(png)).toBeNull();
    const at300 = setPngResolution(png, 300);
    expect(await read(at300)).toBeCloseTo(300, 1);
    const at72 = setPngResolution(at300, 72);
    expect(await read(at72)).toBeCloseTo(72, 1);
    expect(at72.length).toBe(at300.length);
    expect((await decodePng(at72)).width).toBe(1);
    expect(await read(at72.subarray(0, 60))).toBeCloseTo(72, 1);
    for (const edge of [MIN_RESOLUTION, MAX_RESOLUTION]) {
      expect(Math.abs((await read(setPngResolution(png, edge)))! - edge)).toBeLessThan(0.013);
    }
  });

  it('读取跨过或位于 64 KiB 之后的 PNG 分辨率块', async () => {
    const png = await encodePng({ width: 1, height: 1, data: new Uint8ClampedArray(4) });
    const at300 = setPngResolution(png, 300);
    // PNG 签名与 IHDR 共 33 字节，在其后插入一个文本块。
    for (const physOffset of [65530, 65526, 65560]) {
      const text = new Uint8Array(physOffset - 33 - 12).fill(65);
      text.set([65, 0]);
      const file = new Blob([
        toArrayBuffer(at300.subarray(0, 33)),
        toArrayBuffer(pngChunk('tEXt', text)),
        toArrayBuffer(at300.subarray(33)),
      ]);
      expect(await readImageResolution(file)).toBeCloseTo(300, 1);
    }
  });

  it('JPEG 改写已有 JFIF 段，没有时在 SOI 后插入', async () => {
    const jfif = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00,
      0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
    ]);
    expect(readJpegResolution(jfif)).toBeNull();
    const patched = setJpegResolution(jfif, 300);
    expect(patched.length).toBe(jfif.length);
    expect(readJpegResolution(patched)).toBe(300);

    const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
    const inserted = setJpegResolution(bare, 150);
    expect(inserted.length).toBe(bare.length + 18);
    expect(await readImageResolution(new Blob([toArrayBuffer(inserted)]))).toBe(150);
  });

  it('不认识的数据原样返回', async () => {
    const junk = new Uint8Array([1, 2, 3, 4]);
    expect(setPngResolution(junk, 300)).toBe(junk);
    expect(setJpegResolution(junk, 300)).toBe(junk);
    expect(await readImageResolution(new Blob([junk]))).toBeNull();
  });
});
