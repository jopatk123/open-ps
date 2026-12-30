// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  imageFileFromClipboard,
  pixelBlockFromBlob,
  pasteOrigin,
  setClipboardSnapshot,
  clipboardSnapshot,
  clearClipboard,
  clonePixels,
} from '../../src/app/clipboard';
import { createDocument } from '../../src/document/createDocument';
import { extractLayerSprite } from '../../src/document/ops/floatPixels';
import { Selection } from '../../src/document/Selection';
import { writePixels } from '../../src/document/surface';

describe('内部剪贴板', () => {
  it('pasteOrigin 同文档保持原位，否则贴到视口中心', () => {
    expect(
      pasteOrigin({
        sameDocument: true,
        sourceX: 4,
        sourceY: 6,
        spriteW: 2,
        spriteH: 2,
        view: { x: 0, y: 0, width: 100, height: 100 },
      }),
    ).toEqual({ x: 4, y: 6 });
    expect(
      pasteOrigin({
        sameDocument: false,
        sourceX: 4,
        sourceY: 6,
        spriteW: 10,
        spriteH: 8,
        view: { x: 20, y: 10, width: 40, height: 30 },
      }),
    ).toEqual({ x: 35, y: 21 });
  });

  it('只保留最新一份快照', () => {
    clearClipboard();
    setClipboardSnapshot({
      pixels: { data: new Uint8ClampedArray([1, 2, 3, 255]), width: 1, height: 1 },
      x: 0,
      y: 0,
      sourceDocumentId: null,
    });
    const first = clipboardSnapshot()!;
    setClipboardSnapshot({
      pixels: { data: new Uint8ClampedArray([9, 8, 7, 255]), width: 1, height: 1 },
      x: 2,
      y: 3,
      sourceDocumentId: null,
    });
    expect(clipboardSnapshot()?.x).toBe(2);
    expect(clipboardSnapshot()?.pixels.data[0]).toBe(9);
    first.pixels.data[0] = 0;
    expect(clipboardSnapshot()?.pixels.data[0]).toBe(9);
    clearClipboard();
    expect(clipboardSnapshot()).toBeNull();
  });

  it('clonePixels 不共享缓冲', () => {
    const src = { data: new Uint8ClampedArray([1, 0, 0, 255]), width: 1, height: 1 };
    const copy = clonePixels(src);
    src.data[0] = 9;
    expect(copy.data[0]).toBe(1);
  });

  it('无选区拷贝整层，有选区只提取选中像素', () => {
    const doc = createDocument({
      name: 't',
      width: 4,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const layer = doc.activeLayer!;
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1 },
      1,
      2,
    );
    const whole = extractLayerSprite(layer, null);
    expect(whole?.rect).toEqual({ x: 0, y: 0, width: 4, height: 4 });
    const sel = Selection.fromRect(4, 4, { x: 1, y: 2, width: 1, height: 1 });
    const part = extractLayerSprite(layer, sel);
    expect(part?.rect).toEqual({ x: 1, y: 2, width: 1, height: 1 });
    expect([...part!.pixels.data]).toEqual([255, 0, 0, 255]);
    const miss = extractLayerSprite(
      layer,
      Selection.fromRect(4, 4, { x: 3, y: 3, width: 1, height: 1 }),
    );
    expect(miss).toBeNull();
  });

  it('从 DataTransfer 读取 image 文件', () => {
    const file = new File([new Uint8Array([1])], 'a.png', { type: 'image/png' });
    const items = [
      {
        kind: 'file',
        type: 'image/png',
        getAsFile: () => file,
      },
    ];
    const data = {
      items,
      files: [file],
    } as unknown as DataTransfer;
    expect(imageFileFromClipboard(data)?.name).toBe('a.png');
    expect(imageFileFromClipboard(null)).toBeNull();
    const untyped = new File([''], '截图.PNG');
    expect(imageFileFromClipboard({ items: [], files: [untyped] } as unknown as DataTransfer)).toBe(
      untyped,
    );
  });

  it('超限图片在创建像素缓冲前拒绝并释放位图', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', async () => ({ width: 8193, height: 1, close }));
    try {
      await expect(pixelBlockFromBlob(new Blob())).rejects.toMatchObject({
        code: 'invalid-size',
        width: 8193,
        height: 1,
      });
      expect(close).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
