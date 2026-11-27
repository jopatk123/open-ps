// @vitest-environment node
import { describe, expect, it } from 'vitest';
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
        marquee: { mode: 'new', shape: 'rect', feather: 0 },
        magicWand: { mode: 'new', tolerance: 32, contiguous: true },
        brush: { size: 1, hardness: 100, opacity: 100, maskMode: 'hide' },
        eyedropper: { sampleSize: 'point', sample: 'current' },
        clone: { size: 1, hardness: 100, opacity: 100, aligned: true },
        fill: { tolerance: 32, contiguous: true, opacity: 50 },
        text: defaultTextToolOptions('sans-serif', { fontSize: 16 }),
      },
    });
    tool.pointerDown(pointer(0.1, 0.1), ctx);
    expect(px(d, 0, 0)).toEqual([128, 128, 128, 255]);
  });
});
