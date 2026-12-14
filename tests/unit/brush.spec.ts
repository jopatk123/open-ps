// @vitest-environment node
import type { TilePreview } from '../../src/document/ops/compositeLayers';
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { readPixels } from '../../src/document/surface';
import { BrushTool } from '../../src/tools/brush/BrushTool';
import { dabCoverage } from '../../src/tools/brush/dab';
import { pointer, toolContext } from './toolContext';

describe('画笔盖印', () => {
  it('硬度 100% 时半径内为 1，半径外为 0', () => {
    expect(dabCoverage(0, 0, 4, 1)).toBe(1);
    expect(dabCoverage(3.9, 0, 4, 1)).toBe(1);
    expect(dabCoverage(4, 0, 4, 1)).toBe(0);
  });

  it('单击 1px 硬笔在指针像素上落下拾色器颜色，一步撤销', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const tool = new BrushTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(2.01, 3.01), ctx);
    tool.pointerUp(pointer(2.01, 3.01), ctx);
    const px = readPixels(d.activeLayer!.surface, { x: 2, y: 3, width: 1, height: 1 }).data;
    expect([...px]).toEqual([255, 0, 0, 255]);
    expect(d.history.undoLabel).toBe('画笔');
    d.undo();
    const cleared = readPixels(d.activeLayer!.surface, { x: 2, y: 3, width: 1, height: 1 }).data;
    expect(cleared[3]).toBe(0);
  });

  it('选区外不着墨', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    d.setSelection(Selection.fromRect(8, 8, { x: 0, y: 0, width: 2, height: 2 }));
    const tool = new BrushTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(5.2, 5.2), ctx);
    tool.pointerUp(pointer(5.2, 5.2), ctx);
    const px = readPixels(d.activeLayer!.surface, { x: 5, y: 5, width: 1, height: 1 }).data;
    expect(px[3]).toBe(0);
    expect(d.history.canUndo).toBe(false);
  });
  it('指针中断时提交已画出的笔画', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const tool = new BrushTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(2.01, 3.01), ctx);
    tool.pointerMove(pointer(4.01, 3.01), ctx);
    tool.pointerCancel(ctx);
    expect([
      ...readPixels(d.activeLayer!.surface, { x: 2, y: 3, width: 1, height: 1 }).data,
    ]).toEqual([255, 0, 0, 255]);
    expect([
      ...readPixels(d.activeLayer!.surface, { x: 4, y: 3, width: 1, height: 1 }).data,
    ]).toEqual([255, 0, 0, 255]);
    expect(d.history.undoLabel).toBe('画笔');
    expect(tool.busy()).toBe(false);
  });

  it('快速横划覆盖起点到抬笔位置的每一个像素', () => {
    const doc = createDocument({
      name: 't',
      width: 160,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const tool = new BrushTool();
    const ctx = toolContext(doc);
    tool.pointerDown(pointer(1.01, 3.01), ctx);
    tool.pointerMove(pointer(45.03, 3.01), ctx);
    tool.pointerUp(pointer(140.01, 3.01), ctx);
    const row = readPixels(doc.activeLayer!.surface, { x: 0, y: 3, width: 160, height: 1 });
    const alphas = [...row.data].filter((_, i) => i % 4 === 3);
    expect(alphas.slice(1, 141)).toEqual(Array.from({ length: 140 }, () => 255));
    expect(alphas[0]).toBe(0);
    expect(alphas[141]).toBe(0);
    expect(doc.history.undoCount).toBe(1);
  });
});
it('橡皮擦按不透明度擦除并支持一步撤销', () => {
  const doc = createDocument({
    name: 'test',
    width: 5,
    height: 5,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const ctx = toolContext(doc);
  const stroke = (tool: BrushTool) => {
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerUp(pointer(1, 1), ctx);
  };
  const alpha = () =>
    readPixels(doc.activeLayer!.surface, { x: 1, y: 1, width: 1, height: 1 }).data[3];
  stroke(new BrushTool());
  ctx.options.brush.opacity = 50;
  stroke(new BrushTool('eraser'));
  expect(alpha()).toBe(128);
  doc.undo();
  expect(alpha()).toBe(255);
});

it('长斜线按块预览、一次撤销，重绘和历史不扩展为整幅图', async () => {
  const { Compositor } = await import('../../src/canvas/Compositor');
  const doc = createDocument({
    name: 'diagonal',
    width: 1024,
    height: 1024,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const compositor = new Compositor(doc);
  compositor.composite();
  let preview: TilePreview | undefined;
  const ctx = toolContext(doc, {
    setLivePaint(p) {
      preview = p?.tiles;
    },
  });
  const tool = new BrushTool();
  tool.pointerDown(pointer(0.5, 0.5), ctx);
  tool.pointerMove(pointer(1023.5, 1023.5), ctx);
  const visible = { x: 0, y: 0, width: 256, height: 256 };
  const tiles = compositor.previewTiles(preview!, visible);
  expect(tiles).toHaveLength(2);
  expect(compositor.previewTiles(preview!, visible)[0]).toBe(tiles[0]);
  tool.pointerUp(pointer(1023.5, 1023.5), ctx);
  expect(doc.history.usedBytes).toBeLessThan(1.1 * 1024 * 1024);
  expect(doc.history.undoCount).toBe(1);
  const alpha = () =>
    readPixels(compositor.composite(), { x: 128, y: 128, width: 1, height: 1 }).data[3];
  expect(alpha()).toBe(255);
  doc.undo();
  expect(alpha()).toBe(0);
  doc.redo();
  expect(alpha()).toBe(255);
  compositor.dispose();
});
