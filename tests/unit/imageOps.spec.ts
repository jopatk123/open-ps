// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { AddLayerCommand } from '../../src/document/history/commands/AddLayerCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../../src/document/history/commands/SetLayerPropsCommand';
import { Layer, type TextSource } from '../../src/document/Layer';
import { originShift } from '../../src/document/ops/canvasGeometry';
import { canvasSizeCommand } from '../../src/document/ops/canvasSize';
import { cropCommand } from '../../src/document/ops/crop';
import { imageSizeCommand } from '../../src/document/ops/imageSize';
import { compositeLayers } from '../../src/document/ops/compositeLayers';
import {
  mergeDownCommand,
  mergeVisibleCommand,
  stampVisibleCommand,
} from '../../src/document/ops/merge';
import { resamplePixels } from '../../src/document/ops/resample';
import { Selection } from '../../src/document/Selection';
import {
  createSurface,
  isSoftwareCanvas,
  readPixels,
  writePixels,
} from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';

function doc(w = 8, h = 6) {
  return createDocument({
    name: 't',
    width: w,
    height: h,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}

function pixel(d: ReturnType<typeof doc>, x: number, y: number, layer = 0) {
  const s = d.layers[layer]!.surface;
  const data = readPixels(s, { x, y, width: 1, height: 1 }).data;
  return [data[0], data[1], data[2], data[3]];
}

function paint(layer: Layer, x: number, y: number, color: [number, number, number, number]) {
  writePixels(layer.surface, { data: new Uint8ClampedArray(color), width: 1, height: 1 }, x, y);
}

function canvasPixel(d: ReturnType<typeof doc>, x: number, y: number) {
  const surface = createSurface(d.width, d.height);
  compositeLayers(d.layers, surface, { x: 0, y: 0, width: d.width, height: d.height });
  const data = readPixels(surface, { x, y, width: 1, height: 1 }).data;
  return [data[0], data[1], data[2], data[3]];
}

function grayLayer(name: string, value: number, opts: { blendMode?: Layer['blendMode'] } = {}) {
  return new Layer({
    name,
    width: 1,
    height: 1,
    fill: { r: value, g: value, b: value, a: 255 },
    blendMode: opts.blendMode,
  });
}

it('替换文字图层像素后移除旧文字信息，撤销时恢复', () => {
  const text: TextSource = {
    content: '字',
    fontFamily: 'sans-serif',
    fontSizePx: 12,
    color: RGBA_WHITE,
    align: 'left',
  };
  const edits = [
    (d: ReturnType<typeof doc>) => cropCommand(d, { x: 1, y: 1, width: 6, height: 4 }, '裁剪'),
    (d: ReturnType<typeof doc>) =>
      imageSizeCommand(d, { width: 12, height: 10, method: 'nearest', label: '图像大小' }),
    (d: ReturnType<typeof doc>) =>
      canvasSizeCommand(d, {
        width: 12,
        height: 10,
        relative: false,
        anchorX: 0,
        anchorY: 0,
        extend: 'white',
        foreground: RGBA_WHITE,
        label: '画布大小',
      }),
  ];
  for (const edit of edits) {
    const d = doc();
    const layer = d.layers[0]!;
    layer.text = text;
    d.execute(edit(d)!);
    expect(layer.text).toBeUndefined();
    d.undo();
    expect(layer.text).toEqual(text);
    d.redo();
    expect(layer.text).toBeUndefined();
  }
});

describe('画布锚点位移', () => {
  it('左/中/右锚点对应扩展方向', () => {
    expect(originShift(100, 140, 0)).toBe(0);
    expect(originShift(100, 140, 2)).toBe(40);
    expect(originShift(100, 140, 1)).toBe(20);
    expect(originShift(100, 80, 2)).toBe(-20);
    expect(originShift(100, 81, 1)).toBe(-10);
  });
});

describe('画布大小', () => {
  it('向右下扩展透明不改像素，撤销后复原', () => {
    const d = doc();
    paint(d.layers[0]!, 0, 0, [10, 20, 30, 255]);
    d.execute(
      canvasSizeCommand(d, {
        width: 10,
        height: 8,
        relative: false,
        anchorX: 0,
        anchorY: 0,
        extend: 'transparent',
        foreground: { r: 0, g: 0, b: 0, a: 255 },
        label: '画布大小',
      })!,
    );
    expect(d.width).toBe(10);
    expect(d.height).toBe(8);
    expect(d.layers[0]!.x).toBe(0);
    expect(pixel(d, 0, 0)).toEqual([10, 20, 30, 255]);
    d.undo();
    expect(d.width).toBe(8);
    expect(d.height).toBe(6);
    expect(pixel(d, 0, 0)).toEqual([10, 20, 30, 255]);
  });

  it('相对尺寸 + 居中锚点 + 白色扩展只填新区域', () => {
    const d = doc(4, 4);
    paint(d.layers[0]!, 0, 0, [1, 2, 3, 255]);
    d.execute(
      canvasSizeCommand(d, {
        width: 2,
        height: 0,
        relative: true,
        anchorX: 1,
        anchorY: 1,
        extend: 'white',
        foreground: { r: 9, g: 9, b: 9, a: 255 },
        label: '画布大小',
      })!,
    );
    expect(d.width).toBe(6);
    expect(d.height).toBe(4);
    expect(d.layers[0]!.x).toBe(0);
    expect(pixel(d, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(d, 1, 0)).toEqual([1, 2, 3, 255]);
  });

  it('仅缩小画布时保留底层的表面和像素', () => {
    const d = doc(4, 4);
    const bottom = d.layers[0]!;
    bottom.x = 2;
    const surface = bottom.surface;
    d.execute(
      canvasSizeCommand(d, {
        width: 2,
        height: 2,
        relative: false,
        anchorX: 0,
        anchorY: 0,
        extend: 'white',
        foreground: RGBA_WHITE,
        label: '画布大小',
      })!,
    );
    expect(bottom.surface).toBe(surface);
    expect(bottom.x).toBe(2);
  });

  it('彩色扩展保留新可见区域中原有的图层像素', () => {
    const d = doc(4, 4);
    const bottom = d.layers[0]!;
    bottom.x = 2;
    paint(bottom, 2, 0, [10, 20, 30, 255]);
    d.execute(
      canvasSizeCommand(d, {
        width: 7,
        height: 4,
        relative: false,
        anchorX: 0,
        anchorY: 0,
        extend: 'foreground',
        foreground: { r: 1, g: 2, b: 3, a: 255 },
        label: '画布大小',
      })!,
    );
    expect(pixel(d, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(d, 4, 0)).toEqual([10, 20, 30, 255]);
    expect(pixel(d, 6, 0)).toEqual([1, 2, 3, 255]);
  });
});

describe('图像大小', () => {
  it('邻近采样放大并一步撤销', () => {
    const d = doc(2, 2);
    paint(d.layers[0]!, 0, 0, [255, 0, 0, 255]);
    paint(d.layers[0]!, 1, 0, [0, 255, 0, 255]);
    d.execute(imageSizeCommand(d, { width: 4, height: 4, method: 'nearest', label: '图像大小' })!);
    expect(d.width).toBe(4);
    expect(d.height).toBe(4);
    expect(pixel(d, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(d, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(d, 2, 0)).toEqual([0, 255, 0, 255]);
    d.undo();
    expect(d.width).toBe(2);
    expect(pixel(d, 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('选区随文档缩放', () => {
    const d = doc(4, 4);
    d.setSelection(Selection.fromRect(4, 4, { x: 0, y: 0, width: 2, height: 2 }));
    const bounds: number[] = [];
    d.events.on('selection', () => bounds.push(d.selection!.bounds.width));
    d.execute(imageSizeCommand(d, { width: 8, height: 8, method: 'nearest', label: '图像大小' })!);
    expect(d.selection?.bounds).toEqual({ x: 0, y: 0, width: 4, height: 4 });
    d.undo();
    d.redo();
    expect(bounds).toEqual([4, 2, 4]);
  });

  it('按图层边界缩放，相邻的图层仍然拼接在同一条边界', () => {
    const d = doc(3, 1);
    const left = new Layer({ name: '左', x: 1, width: 1, height: 1 });
    const right = new Layer({ name: '右', x: 2, width: 1, height: 1 });
    d.insertLayer(left, 1);
    d.insertLayer(right, 2);
    d.execute(imageSizeCommand(d, { width: 5, height: 1, method: 'nearest', label: '图像大小' })!);
    expect(left.x + left.surface.width).toBe(right.x);
    expect(right.x + right.surface.width).toBe(d.width);
  });

  it('只改分辨率时不重采样，并可一步撤销', () => {
    const d = doc(2, 2);
    paint(d.layers[0]!, 0, 0, [255, 0, 0, 255]);
    const surface = d.layers[0]!.surface;
    const opts = { width: 2, height: 2, method: 'bicubic' as const, label: '图像大小' };
    expect(imageSizeCommand(d, { ...opts, resolution: 72 })).toBeNull();
    d.execute(imageSizeCommand(d, { ...opts, resolution: 300 })!);
    expect(d.resolution).toBe(300);
    expect(d.layers[0]!.surface).toBe(surface);
    expect(pixel(d, 0, 0)).toEqual([255, 0, 0, 255]);
    d.undo();
    expect(d.resolution).toBe(72);
    d.redo();
    expect(d.resolution).toBe(300);
  });

  it('重采样与改分辨率合并为一步', () => {
    const d = doc(2, 2);
    d.execute(
      imageSizeCommand(d, {
        width: 4,
        height: 4,
        method: 'nearest',
        resolution: 144,
        label: '图像大小',
      })!,
    );
    expect([d.width, d.resolution]).toEqual([4, 144]);
    d.undo();
    expect([d.width, d.resolution]).toEqual([2, 72]);
  });

  it('画布大小与裁剪保留分辨率', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 4,
      resolution: 300,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    d.execute(
      canvasSizeCommand(d, {
        width: 8,
        height: 8,
        relative: false,
        anchorX: 1,
        anchorY: 1,
        extend: 'transparent',
        foreground: RGBA_WHITE,
        label: '画布大小',
      })!,
    );
    d.undo();
    expect(d.resolution).toBe(300);
  });
});

describe('重采样', () => {
  it('两次线性混合相邻像素', () => {
    const src = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
    };
    const out = resamplePixels(src, 1, 1, 'bilinear');
    expect(out.data[0]).toBeGreaterThan(100);
    expect(out.data[2]).toBeGreaterThan(100);
    expect(out.data[3]).toBe(255);
  });

  it('单轴大幅缩小时也采样到外围像素', () => {
    const src = { width: 8, height: 1, data: new Uint8ClampedArray(32) };
    src.data.set([255, 0, 0, 255]);
    src.data.set([255, 0, 0, 255], 28);
    expect([...resamplePixels(src, 1, 1, 'bilinear').data]).toEqual([255, 0, 0, 64]);
  });
});

describe('裁剪', () => {
  it('裁掉框外像素并同步所有图层', () => {
    const d = doc(8, 8);
    const extra = new Layer({ name: '图层 1', width: 8, height: 8 });
    paint(extra, 2, 2, [0, 255, 0, 255]);
    d.execute(
      new AddLayerCommand({
        layer: extra,
        index: 1,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    paint(d.layers[0]!, 2, 2, [255, 0, 0, 255]);
    d.execute(cropCommand(d, { x: 2, y: 2, width: 3, height: 3 }, '裁剪')!);
    expect(d.width).toBe(3);
    expect(d.height).toBe(3);
    expect(pixel(d, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(d, 0, 0, 1)).toEqual([0, 255, 0, 255]);
    d.undo();
    expect(d.width).toBe(8);
  });

  it('全画布裁剪也删除画布外像素并清除选区，撤销时恢复', () => {
    const d = doc(4, 4);
    const layer = d.layers[0]!;
    layer.x = -1;
    paint(layer, 0, 0, [20, 30, 40, 255]);
    d.setSelection(Selection.fromRect(4, 4, { x: 0, y: 0, width: 1, height: 1 }));
    const crop = { x: 0, y: 0, width: 4, height: 4 };
    d.execute(cropCommand(d, crop, '裁剪')!);
    expect(layer.x).toBe(0);
    expect(layer.surface.width).toBe(3);
    expect(d.selection).toBeNull();
    expect(cropCommand(d, crop, '裁剪')).toBeNull();
    d.undo();
    expect(layer.x).toBe(-1);
    expect(pixel(d, 0, 0)).toEqual([20, 30, 40, 255]);
    expect(d.selection?.bounds).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});

describe('合并图层', () => {
  it('向下合并烘焙透明度并沿用下层名称', () => {
    const d = doc(4, 4);
    const top = new Layer({ name: '图层 1', width: 4, height: 4 });
    paint(top, 0, 0, [255, 0, 0, 255]);
    top.opacity = 0.5;
    top.blendMode = 'multiply';
    d.execute(
      new AddLayerCommand({
        layer: top,
        index: 1,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    d.execute(mergeDownCommand(d, '向下合并')!);
    expect(d.layers).toHaveLength(1);
    expect(d.layers[0]!.name).toBe('背景');
    expect(d.layers[0]!.opacity).toBe(1);
    expect(d.layers[0]!.blendMode).toBe('normal');
    const p = pixel(d, 0, 0);
    expect(p[0]).toBeGreaterThan(200);
    expect(p[3]).toBe(255);
    d.undo();
    expect(d.layers.map((l) => l.name)).toEqual(['背景', '图层 1']);
  });

  it('合并可见图层会扔掉隐藏层', () => {
    const d = doc(2, 2);
    const mid = new Layer({ name: '隐藏', width: 2, height: 2 });
    const top = new Layer({ name: '图层 1', width: 2, height: 2 });
    paint(top, 0, 0, [0, 0, 255, 255]);
    d.execute(
      new AddLayerCommand({
        layer: mid,
        index: 1,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    d.execute(
      new AddLayerCommand({
        layer: top,
        index: 2,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    d.execute(
      new SetLayerPropsCommand({
        layerId: mid.id,
        before: snapshotLayerProps(mid),
        after: { ...snapshotLayerProps(mid), visible: false },
        label: '图层可见性',
      }),
    );
    d.execute(mergeVisibleCommand(d, '合并图层')!);
    expect(d.layers).toHaveLength(1);
    expect(pixel(d, 0, 0)).toEqual([0, 0, 255, 255]);
  });

  it('栈底正片叠底向下合并保持画布灰度 78', () => {
    const d = doc(1, 1);
    paint(d.layers[0]!, 0, 0, [100, 100, 100, 255]);
    const top = grayLayer('图层 1', 200, { blendMode: 'multiply' });
    d.insertLayer(top, 1);
    d.selectLayer(top.id);
    expect(canvasPixel(d, 0, 0)[0]).toBe(78);
    d.execute(mergeDownCommand(d, '向下合并')!);
    expect(d.layers).toHaveLength(1);
    expect(canvasPixel(d, 0, 0)[0]).toBe(78);
    d.undo();
    expect(d.layers).toHaveLength(2);
    expect(canvasPixel(d, 0, 0)[0]).toBe(78);
  });

  it('三层正片叠底不能独立向下合并，避免画面从 78 变成 200', () => {
    const d = doc(1, 1);
    paint(d.layers[0]!, 0, 0, [100, 100, 100, 255]);
    const mid = new Layer({ name: '中间', width: 1, height: 1 });
    const top = grayLayer('图层 1', 200, { blendMode: 'multiply' });
    d.insertLayer(mid, 1);
    d.insertLayer(top, 2);
    d.selectLayer(top.id);
    expect(canvasPixel(d, 0, 0)[0]).toBe(78);
    expect(mergeDownCommand(d, '向下合并')).toBeNull();
    expect(d.layers).toHaveLength(3);
    expect(d.history.canUndo).toBe(false);
    expect(canvasPixel(d, 0, 0)[0]).toBe(78);
  });

  it('普通混合的三层可以安全向下合并', () => {
    const d = doc(1, 1);
    paint(d.layers[0]!, 0, 0, [100, 100, 100, 255]);
    const mid = new Layer({ name: '中间', width: 1, height: 1 });
    const top = grayLayer('图层 1', 200);
    d.insertLayer(mid, 1);
    d.insertLayer(top, 2);
    d.selectLayer(top.id);
    const before = canvasPixel(d, 0, 0);
    d.execute(mergeDownCommand(d, '向下合并')!);
    expect(canvasPixel(d, 0, 0)).toEqual(before);
  });

  it('正常混合的半透明像素在最后一行发生取整差异时拒绝合并', () => {
    const d = doc(512, 513);
    const mid = new Layer({ name: '中间', width: 512, height: 513, opacity: 0.5 });
    const top = new Layer({ name: '顶部', width: 512, height: 513, opacity: 0.5 });
    paint(mid, 511, 512, [0, 0, 0, 255]);
    paint(top, 511, 512, [255, 255, 255, 255]);
    d.insertLayer(mid, 1);
    d.insertLayer(top, 2);
    d.selectLayer(top.id);

    expect(canvasPixel(d, 511, 512)).toEqual([192, 192, 192, 255]);
    expect(mergeDownCommand(d, '向下合并')).toBeNull();
    expect(d.activeLayer).toBe(top);
  });

  it('盖印可见图层匹配画布合成并保留源层', () => {
    const d = doc(2, 2);
    paint(d.layers[0]!, 0, 0, [100, 100, 100, 255]);
    paint(d.layers[0]!, 0, 1, [24, 48, 72, 128]);
    paint(d.layers[0]!, 1, 1, [0, 0, 0, 0]);
    const hidden = grayLayer('隐藏', 0);
    hidden.visible = false;
    const top = new Layer({
      name: '图层 1',
      width: 2,
      height: 1,
      x: -1,
      blendMode: 'multiply',
    });
    paint(top, 0, 0, [10, 10, 10, 255]);
    paint(top, 1, 0, [200, 200, 200, 255]);
    d.insertLayer(hidden, 1);
    d.insertLayer(top, 2);
    d.selectLayer(top.id);
    expect(canvasPixel(d, 0, 0)[0]).toBe(78);
    const text: TextSource = {
      content: '字',
      fontFamily: 'sans-serif',
      fontSizePx: 12,
      color: RGBA_WHITE,
      align: 'left',
    };
    top.text = text;
    d.execute(stampVisibleCommand(d, '盖印可见图层', '图层 2')!);
    expect(d.layers.map((l) => l.name)).toEqual(['背景', '隐藏', '图层 1', '图层 2']);
    expect(d.layers[1]!.visible).toBe(false);
    expect(d.layers[2]!.text).toEqual(text);
    const stamp = d.layers[3]!;
    expect(stamp.blendMode).toBe('normal');
    expect(stamp.x).toBe(0);
    expect(stamp.surface.width).toBe(2);
    expect(pixel(d, 0, 0, 3)[0]).toBe(78);
    expect(pixel(d, 0, 0, 3)[3]).toBe(255);
    expect(pixel(d, 0, 1, 3)).toEqual([24, 48, 72, 128]);
    expect(pixel(d, 1, 1, 3)).toEqual([0, 0, 0, 0]);
    expect(d.layers.map((layer) => layer.visible)).toEqual([true, false, true, true]);
    d.undo();
    expect(d.layers.map((l) => l.name)).toEqual(['背景', '隐藏', '图层 1']);
    expect(d.activeLayer).toBe(top);
    expect(top.text).toEqual(text);
    expect(top.x).toBe(-1);
    expect(d.layers.map((layer) => layer.visible)).toEqual([true, false, true]);
    d.redo();
    expect(d.activeLayer).toBe(stamp);
    expect(pixel(d, 0, 1, 3)).toEqual([24, 48, 72, 128]);
  });

  it('合并只含零不透明度的可见图层时得到透明结果', () => {
    const d = doc(2, 2);
    const bottom = d.layers[0]!;
    bottom.opacity = 0;
    const top = new Layer({ name: '图层 1', width: 2, height: 2, opacity: 0, fill: RGBA_WHITE });
    d.insertLayer(top, 1);
    d.selectLayer(top.id);
    d.execute(mergeVisibleCommand(d, '合并图层')!);
    expect(d.layers).toEqual([bottom]);
    expect(d.activeLayer).toBe(bottom);
    expect(pixel(d, 0, 0)).toEqual([0, 0, 0, 0]);
    d.undo();
    expect(d.layers).toEqual([bottom, top]);
    expect(d.activeLayer).toBe(top);
    expect(bottom.opacity).toBe(0);
  });
});

describe('软件表面', () => {
  it('测试环境使用软件画布', () => {
    const d = doc();
    expect(isSoftwareCanvas(d.layers[0]!.surface)).toBe(true);
  });
});
