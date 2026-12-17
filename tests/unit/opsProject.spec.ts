// @vitest-environment node
import { defaultEffects } from '../../src/document/textEffects';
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
      locked: true,
      text: {
        content: 'Hi',
        fontFamily: 'Arial',
        fontSizePx: 16,
        color: { r: 1, g: 2, b: 3, a: 255 },
        align: 'center',
        tracking: 40,
        effects: {
          ...defaultEffects,
          shadow: true,
          stroke: true,
          background: true,
          shadowAngle: 120,
          strokeColor: '#ff0088',
        },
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
    const opened = await importOpsBytes(bytes, { fileName: '海报.ops' });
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
    expect(top.locked).toBe(true);
    expect(opened.layers[0]!.locked).toBe(false);
    expect(top.opacity).toBe(0.5);
    expect(top.x).toBe(1);
    expect(top.y).toBe(2);
    expect(top.text?.content).toBe('Hi');
    expect(top.text?.tracking).toBe(40);
    expect(top.text?.effects).toEqual(overlay.text?.effects);
    expect([
      ...readPixels(opened.layers[0]!.surface, { x: 0, y: 0, width: 1, height: 1 }).data,
    ]).toEqual([12, 34, 56, 255]);
  });

  it('异步保存期间的更新不会混入已开始编码的工程', async () => {
    const doc = createDocument({
      name: '保存前',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const top = new Layer({ name: '原图层', width: 1, height: 1 });
    doc.layers.push(top);
    doc.setActiveLayer(top.id);
    const saving = encodeOps(doc);

    doc.name = '保存后';
    doc.layers[0]!.name = '新背景';
    top.name = '新图层';
    writePixels(
      top.surface,
      { data: new Uint8ClampedArray([1, 2, 3, 255]), width: 1, height: 1 },
      0,
      0,
    );
    doc.setActiveLayer(doc.layers[0]!.id);

    const opened = await importOpsBytes(await saving);
    expect(opened.name).toBe('保存前');
    expect(opened.layers.map((layer) => layer.name)).toEqual(['背景', '原图层']);
    expect(opened.activeLayerId).toBe(top.id);
    expect([
      ...readPixels(opened.layers[1]!.surface, { x: 0, y: 0, width: 1, height: 1 }).data,
    ]).toEqual([0, 0, 0, 0]);
  });

  it('可往返 256 个图层以及独立的 manifest 条目', async () => {
    const base = new Layer({ name: '背景', width: 1, height: 1 });
    const doc = createDocument({
      name: '多图层',
      width: 1,
      height: 1,
      baseLayerName: base.name,
      nextLayerNumber: 1,
    });
    for (let i = 1; i < 256; i++) doc.layers.push(base.clone(`图层 ${i}`));
    const opened = await importOpsBytes(await encodeOps(doc));
    expect(opened.layers).toHaveLength(256);
    expect(opened.layers.at(-1)?.name).toBe('图层 255');
  });

  it('拒绝缺失结束块的 PNG', async () => {
    const png = await encodePng({ width: 1, height: 1, data: new Uint8ClampedArray(4) });
    await expect(decodePng(png.subarray(0, -12))).rejects.toThrow('truncated');
  });

  it('拒绝错误的 manifest', () => {
    expect(() => parseOpsManifest('{"kind":"nope"}')).toThrow();
    expect(() => parseOpsManifest('not-json')).toThrow();
  });

  it('旧工程缺少 locked 字段时按未锁定打开', () => {
    const json = JSON.stringify({
      schemaVersion: 1,
      kind: 'open-ps-project',
      name: '旧',
      width: 1,
      height: 1,
      activeLayerId: 'a',
      nextLayerNumber: 2,
      layers: [
        {
          id: 'a',
          name: '背景',
          visible: true,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
          file: 'layers/a.png',
          text: null,
        },
      ],
    });
    expect(parseOpsManifest(json).layers[0]!.locked).toBe(false);
    expect(parseOpsManifest(json).resolution).toBe(72);
    const withResolution = (resolution: unknown) =>
      JSON.stringify({ ...(JSON.parse(json) as object), resolution });
    expect(parseOpsManifest(withResolution(300)).resolution).toBe(300);
    expect(() => parseOpsManifest(withResolution(0))).toThrow('resolution');
    expect(parseOpsManifest(withResolution(null)).resolution).toBe(72);
  });

  it('文档分辨率随工程往返', async () => {
    const doc = createDocument({
      name: '海报',
      width: 4,
      height: 4,
      resolution: 300,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const opened = await importOpsBytes(await encodeOps(doc));
    expect(opened.resolution).toBe(300);
  });
});

it('工作路径随工程往返，裁剪同步移动控制柄且可撤销', async () => {
  const { cropCommand } = await import('../../src/document/ops/crop');
  const { workPathCommand } = await import('../../src/document/history/commands/workPathCommand');
  const doc = createDocument({
    name: '路径',
    width: 10,
    height: 10,
    baseLayerName: '背景',
    nextLayerNumber: 2,
  });
  const path = {
    closed: false,
    anchors: [{ point: { x: 4, y: 5 }, inHandle: null, outHandle: { x: 6, y: 7 }, corner: true }],
  };
  doc.execute(workPathCommand(null, path, '添加锚点'));
  expect(doc.dirty).toBe(true);
  const copy = await importOpsBytes(await encodeOps(doc));
  expect(copy.workPath).toEqual(path);
  copy.execute(cropCommand(copy, { x: 1, y: 2, width: 6, height: 6 }, '裁剪')!);
  expect(copy.workPath?.anchors[0]?.outHandle).toEqual({ x: 5, y: 5 });
  copy.undo();
  expect(copy.workPath).toEqual(path);
});
