// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { readPixels, writePixels } from '../../src/document/surface';
import { encodeOps } from '../../src/export/encodeOps';
import { importOpsBytes } from '../../src/export/importOps';
import { parseOpsManifest } from '../../src/export/opsManifest';
import { decodePng, encodePng } from '../../src/export/png';
import { packZipStore, unpackZip, ZipError } from '../../src/export/zip';

describe('分层工程 .ops', () => {
  it('ZIP Store 往返，并拒绝路径穿越', async () => {
    const packed = packZipStore([
      { name: 'manifest.json', data: new Uint8Array([1, 2, 3]) },
      { name: 'layers/a.png', data: new Uint8Array([9, 8, 7]) },
    ]);
    expect([...packed.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const entries = await unpackZip(packed);
    expect(entries.map((e) => e.name)).toEqual(['manifest.json', 'layers/a.png']);
    expect([...entries[1]!.data]).toEqual([9, 8, 7]);
    expect(() => packZipStore([{ name: '../secret', data: new Uint8Array([1]) }])).toThrow(
      ZipError,
    );
  });

  it('PNG RGBA 往返', async () => {
    const src = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 128]),
    };
    const png = await encodePng(src);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const decoded = await decodePng(png);
    expect(decoded.width).toBe(2);
    expect([...decoded.data]).toEqual([...src.data]);
  });

  it('文档往返保留图层、混合模式、偏移与文字', async () => {
    const doc = createDocument({
      name: '海报',
      width: 8,
      height: 6,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: { r: 12, g: 34, b: 56, a: 255 },
    });
    const overlay = new Layer({
      name: '贴纸',
      width: 3,
      height: 2,
      x: 1,
      y: 2,
      opacity: 0.5,
      blendMode: 'multiply',
      text: {
        content: 'Hi',
        fontFamily: 'Arial',
        fontSizePx: 16,
        color: { r: 1, g: 2, b: 3, a: 255 },
        align: 'center',
        tracking: 40,
      },
    });
    writePixels(
      overlay.surface,
      {
        data: new Uint8ClampedArray([
          9, 8, 7, 255, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
        ]),
        width: 3,
        height: 2,
      },
      0,
      0,
    );
    doc.layers.push(overlay);
    doc.setActiveLayer(overlay.id);
    doc.nextLayerNumber = 3;

    const bytes = await encodeOps(doc);
    const opened = await importOpsBytes(bytes, '海报.ops');
    expect(opened.name).toBe('海报');
    expect(opened.dirty).toBe(false);
    expect(opened.width).toBe(8);
    expect(opened.height).toBe(6);
    expect(opened.layers).toHaveLength(2);
    expect(opened.activeLayerId).toBe(overlay.id);
    expect(opened.nextLayerNumber).toBe(3);
    const top = opened.layers[1]!;
    expect(top.name).toBe('贴纸');
    expect(top.blendMode).toBe('multiply');
    expect(top.opacity).toBe(0.5);
    expect(top.x).toBe(1);
    expect(top.y).toBe(2);
    expect(top.text?.content).toBe('Hi');
    expect(top.text?.tracking).toBe(40);
    expect([
      ...readPixels(opened.layers[0]!.surface, { x: 0, y: 0, width: 1, height: 1 }).data,
    ]).toEqual([12, 34, 56, 255]);
  });

  it('拒绝错误的 manifest', () => {
    expect(() => parseOpsManifest('{"kind":"nope"}')).toThrow();
    expect(() => parseOpsManifest('not-json')).toThrow();
  });
});
