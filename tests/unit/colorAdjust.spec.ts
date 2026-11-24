// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { colorAdjust } from '../../src/filters/colorAdjust';
import { handleFilterRequest } from '../../src/filters/dispatch';
import { clampBrightness, clampContrast, clampHue } from '../../src/filters/params';
import { FilterSession } from '../../src/app/filterSession';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { fillSurface, readPixels, writePixels, type PixelBlock } from '../../src/document/surface';

function rgba(w: number, h: number, fill: [number, number, number, number]): PixelBlock['data'] {
  const data = new Uint8ClampedArray(w * h * 4) as PixelBlock['data'];
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return data;
}

function px(
  data: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const i = (y * w + x) * 4;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
}

describe('色彩调整纯函数', () => {
  it('亮度为 0、对比度为 0 时保持原像素', () => {
    const src = rgba(2, 1, [40, 80, 120, 200]);
    const out = colorAdjust(src, 2, 1, { kind: 'brightnessContrast', brightness: 0, contrast: 0 });
    expect([...out]).toEqual([...src]);
  });

  it('正亮度把暗像素抬向白色，负对比度把像素压向中灰', () => {
    const src = rgba(1, 1, [10, 10, 10, 255]);
    const bright = colorAdjust(src, 1, 1, {
      kind: 'brightnessContrast',
      brightness: 150,
      contrast: 0,
    });
    expect(px(bright, 1, 0, 0)[0]).toBe(255);

    const mid = rgba(1, 1, [255, 255, 255, 255]);
    const flattened = colorAdjust(mid, 1, 1, {
      kind: 'brightnessContrast',
      brightness: 0,
      contrast: -50,
    });
    expect(px(flattened, 1, 0, 0)[0]).toBe(128);
  });

  it('色相/饱和度默认为恒等；着色把灰度染成色相环颜色', () => {
    const src = rgba(1, 1, [200, 40, 40, 180]);
    const same = colorAdjust(src, 1, 1, {
      kind: 'hueSaturation',
      hue: 0,
      saturation: 0,
      lightness: 0,
      colorize: false,
    });
    expect([...same]).toEqual([...src]);

    const gray = rgba(1, 1, [128, 128, 128, 255]);
    const colorized = colorAdjust(gray, 1, 1, {
      kind: 'hueSaturation',
      hue: -180,
      saturation: 100,
      lightness: 0,
      colorize: true,
    });
    const [r, g, b, a] = px(colorized, 1, 0, 0);
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
    expect(a).toBe(255);
  });

  it('去色按 Rec.709 转灰度并保留 alpha，反相只改 RGB', () => {
    const src = rgba(1, 1, [255, 0, 0, 128]);
    const gray = colorAdjust(src, 1, 1, { kind: 'desaturate' });
    expect(px(gray, 1, 0, 0)).toEqual([54, 54, 54, 128]);

    const inverted = colorAdjust(src, 1, 1, { kind: 'invert' });
    expect(px(inverted, 1, 0, 0)).toEqual([0, 255, 255, 128]);
    const twice = colorAdjust(inverted, 1, 1, { kind: 'invert' });
    expect([...twice]).toEqual([...src]);
  });

  it('Worker 协议与纯函数结果一致', () => {
    const data = rgba(2, 1, [10, 20, 30, 255]);
    const op = { kind: 'invert' as const };
    const expected = colorAdjust(data, 2, 1, op);
    const response = handleFilterRequest({
      type: 'colorAdjust',
      jobId: 4,
      width: 2,
      height: 1,
      pixels: data.buffer.slice(0) as ArrayBuffer,
      op,
    });
    expect(response.type).toBe('done');
    if (response.type !== 'done' || !response.pixels) throw new Error('expected pixels');
    expect([...new Uint8ClampedArray(response.pixels)]).toEqual([...expected]);
  });

  it('参数钳制在 PRODUCT 范围内', () => {
    expect(clampBrightness(-999)).toBe(-150);
    expect(clampContrast(999)).toBe(100);
    expect(clampHue(200)).toBe(180);
  });
});

describe('色彩调整会话', () => {
  it('全透明图层反相不产生历史记录', async () => {
    const doc = createDocument({
      name: 't',
      width: 2,
      height: 2,
      baseLayerName: '图层',
      nextLayerNumber: 1,
    });
    const session = new FilterSession(doc, doc.activeLayer!);
    expect(await session.commit({ kind: 'invert' }, '反相')).toBe(true);
    expect(doc.history.canUndo).toBe(false);
  });

  it('反相提交后可一步撤销，选区外不变', async () => {
    const doc = createDocument({
      name: 't',
      width: 4,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const layer = doc.activeLayer!;
    fillSurface(layer.surface, { r: 10, g: 20, b: 30, a: 255 });
    writePixels(layer.surface, { data: rgba(1, 1, [200, 0, 0, 255]), width: 1, height: 1 }, 0, 0);
    doc.setSelection(Selection.fromRect(4, 2, { x: 0, y: 0, width: 1, height: 1 }));
    const outsideBefore = [...readPixels(layer.surface, { x: 2, y: 0, width: 1, height: 1 }).data];
    const session = new FilterSession(doc, layer);
    expect(await session.commit({ kind: 'invert' }, '反相')).toBe(true);
    expect([...readPixels(layer.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      55, 255, 255, 255,
    ]);
    expect([...readPixels(layer.surface, { x: 2, y: 0, width: 1, height: 1 }).data]).toEqual(
      outsideBefore,
    );
    doc.undo();
    expect([...readPixels(layer.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      200, 0, 0, 255,
    ]);
  });

  it('去色在灰色像素上不产生历史记录', async () => {
    const doc = createDocument({
      name: 't',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const layer = doc.activeLayer!;
    fillSurface(layer.surface, { r: 40, g: 40, b: 40, a: 255 });
    const session = new FilterSession(doc, layer);
    expect(await session.commit({ kind: 'desaturate' }, '去色')).toBe(true);
    expect(doc.history.canUndo).toBe(false);
  });
});
