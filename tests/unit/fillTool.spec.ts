import { defaultBrush } from '../../src/tools/brush/options';
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Compositor } from '../../src/canvas/Compositor';
import { Layer } from '../../src/document/Layer';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { readPixels, writePixels } from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';
import { FillTool } from '../../src/tools/fill/FillTool';
import { defaultTextToolOptions } from '../../src/tools/Tool';
import { pointer, toolContext } from './toolContext';

function px(d: ReturnType<typeof createDocument>, x: number, y: number) {
  return [...readPixels(d.activeLayer!.surface, { x, y, width: 1, height: 1 }).data];
}

describe('填充工具', () => {
  it('按容差把连通区域填成拾色器颜色，一步撤销', () => {
    const d = createDocument({
      name: 't',
      width: 6,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const red = new Uint8ClampedArray([255, 0, 0, 255]);
    writePixels(d.activeLayer!.surface, { data: red, width: 1, height: 1 }, 3, 1);
    const tool = new FillTool();
    const ctx = toolContext(d, { foreground: { r: 0, g: 0, b: 255, a: 255 } });
    tool.pointerDown(pointer(0.2, 0.2), ctx);
    expect(px(d, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(d, 2, 2)).toEqual([0, 0, 255, 255]);
    expect(px(d, 3, 1)).toEqual([255, 0, 0, 255]);
    expect(d.history.undoLabel).toBe('填充');
    d.undo();
    expect(px(d, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(d, 3, 1)).toEqual([255, 0, 0, 255]);
  });

  it('有选区时只填充选区交集', () => {
    const d = createDocument({
      name: 't',
      width: 6,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    d.setSelection(Selection.fromRect(6, 4, { x: 0, y: 0, width: 2, height: 2 }));
    const tool = new FillTool();
    const ctx = toolContext(d, { foreground: { r: 0, g: 255, b: 0, a: 255 } });
    tool.pointerDown(pointer(0.5, 0.5), ctx);
    expect(px(d, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(px(d, 1, 1)).toEqual([0, 255, 0, 255]);
    expect(px(d, 3, 1)).toEqual([255, 255, 255, 255]);
  });

  it('选区外点击不填充', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    d.setSelection(Selection.fromRect(4, 4, { x: 0, y: 0, width: 1, height: 1 }));
    const tool = new FillTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(3, 3), ctx);
    expect(px(d, 3, 3)).toEqual([255, 255, 255, 255]);
    expect(d.history.canUndo).toBe(false);
  });

  it('不透明度按源上混合', () => {
    const d = createDocument({
      name: 't',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const tool = new FillTool();
    const ctx = toolContext(d, {
      foreground: { r: 0, g: 0, b: 0, a: 255 },
      options: {
        move: { autoSelect: false, snap: true },
        marquee: {
          mode: 'new',
          shape: 'rect',
          feather: 0,
          style: 'normal',
          ratio: { x: 1, y: 1 },
          size: { x: 100, y: 100 },
        },
        pen: { mode: 'new', feather: 0, antiAlias: true, preview: true },
        lasso: { mode: 'new', polygon: false, feather: 0 },
        magicWand: {
          mode: 'new',
          tolerance: 32,
          contiguous: true,
          antiAlias: true,
          expand: 0,
          allLayers: false,
        },
        brush: { ...defaultBrush(), size: 1, hardness: 100, opacity: 100, maskMode: 'hide' },
        eyedropper: { sampleSize: 'point', sample: 'current' },
        clone: { size: 1, hardness: 100, opacity: 100, aligned: true },
        fill: {
          tolerance: 32,
          contiguous: true,
          antiAlias: true,
          expand: 0,
          allLayers: false,
          opacity: 50,
        },
        text: defaultTextToolOptions('sans-serif', { fontSize: 16 }),
      },
    });
    tool.pointerDown(pointer(0.1, 0.1), ctx);
    expect(px(d, 0, 0)).toEqual([128, 128, 128, 255]);
  });
});

function strip() {
  return createDocument({
    name: 'strip',
    width: 7,
    height: 1,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}
it.each([true, false])('选区空隙阻断连续路径，羽化只叠加一次（连续 %s）', (contiguous) => {
  const d = strip();
  d.setSelection(Selection.fromMask(7, 1, Uint8Array.of(0, 255, 128, 0, 255, 255, 0)));
  const ctx = toolContext(d);
  Object.assign(ctx.options.fill, { contiguous, expand: 3 });
  new FillTool().pointerDown(pointer(1, 0), ctx);
  expect(px(d, 1, 0)).toEqual([255, 0, 0, 255]);
  expect(px(d, 2, 0)).toEqual([255, 127, 127, 255]);
  expect(px(d, 3, 0)).toEqual([255, 255, 255, 255]);
  expect(px(d, 4, 0)[1]).toBe(contiguous ? 255 : 0);
});
it('按合成画面取样，仅修改偏移的透明层并支持一步撤销', () => {
  const d = strip(),
    base = d.activeLayer!;
  writePixels(
    base.surface,
    { data: Uint8ClampedArray.of(0, 0, 0, 255), width: 1, height: 1 },
    3,
    0,
  );
  const layer = new Layer({ name: '上色', width: 5, height: 1, x: 1 });
  d.layers.push(layer);
  d.activeLayerId = layer.id;
  d.setSelection(Selection.fromRect(7, 1, { x: 2, y: 0, width: 4, height: 1 }));
  const compositor = new Compositor(d);
  const ctx = toolContext(d, { composite: () => compositor.composite() });
  ctx.options.fill.allLayers = true;
  new FillTool().pointerDown(pointer(2, 0), ctx);
  expect(px(d, 0, 0)[3]).toBe(0);
  expect(px(d, 1, 0)).toEqual([255, 0, 0, 255]);
  expect(px(d, 2, 0)[3]).toBe(0);
  expect(px(d, 3, 0)[3]).toBe(0);
  expect([...readPixels(base.surface, { x: 2, y: 0, width: 1, height: 1 }).data]).toEqual([
    255, 255, 255, 255,
  ]);
  d.undo();
  expect(px(d, 1, 0)[3]).toBe(0);
  compositor.dispose();
});
