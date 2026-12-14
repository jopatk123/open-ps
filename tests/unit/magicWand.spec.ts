// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { writePixels } from '../../src/document/surface';
import { MagicWandTool } from '../../src/tools/magicWand/MagicWandTool';
import { pointer, toolContext } from './toolContext';

function blobDoc() {
  const d = createDocument({
    name: 't',
    width: 8,
    height: 8,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const red = new Uint8ClampedArray(2 * 2 * 4);
  for (let i = 0; i < red.length; i += 4) {
    red[i] = 255;
    red[i + 3] = 255;
  }
  writePixels(d.activeLayer!.surface, { data: red, width: 2, height: 2 }, 1, 1);
  return d;
}

describe('魔棒工具', () => {
  it('点击选取连通颜色，一步撤销', () => {
    const d = blobDoc();
    const tool = new MagicWandTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(1.2, 1.4), ctx);
    tool.pointerUp(pointer(1.2, 1.4), ctx);
    expect(d.selection?.contains(1, 1)).toBe(true);
    expect(d.selection?.contains(2, 2)).toBe(true);
    expect(d.selection?.contains(3, 1)).toBe(false);
    expect(d.history.undoLabel).toBe('选择');
    d.undo();
    expect(d.selection).toBeNull();
  });

  it('Shift 添加到选区，Alt 减去', () => {
    const d = blobDoc();
    d.setSelection(Selection.fromRect(8, 8, { x: 5, y: 5, width: 2, height: 2 }));
    const tool = new MagicWandTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(1.1, 1.1, { shift: true }), ctx);
    tool.pointerUp(pointer(1.1, 1.1, { shift: true }), ctx);
    expect(d.selection?.contains(5, 5)).toBe(true);
    expect(d.selection?.contains(1, 1)).toBe(true);
    tool.pointerDown(pointer(1.1, 1.1, { alt: true }), ctx);
    tool.pointerUp(pointer(1.1, 1.1, { alt: true }), ctx);
    expect(d.selection?.contains(5, 5)).toBe(true);
    expect(d.selection?.contains(1, 1)).toBe(false);
  });

  it('图层外点击不改选区', () => {
    const d = blobDoc();
    d.activeLayer!.x = 4;
    d.activeLayer!.y = 4;
    const tool = new MagicWandTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerUp(pointer(1, 1), ctx);
    expect(d.selection).toBeNull();
    expect(d.history.canUndo).toBe(false);
  });

  it('图层偏移后将命中区域裁剪到文档内', () => {
    const d = blobDoc();
    d.activeLayer!.x = -2;
    d.activeLayer!.y = 2;
    const tool = new MagicWandTool(),
      ctx = toolContext(d);
    tool.pointerDown(pointer(0.5, 3.5), ctx);
    tool.pointerUp(pointer(0.5, 3.5), ctx);
    expect(d.selection?.bounds).toEqual({ x: 0, y: 3, width: 1, height: 2 });
  });
});

it('拖动容差只在松手提交一次，取消不影响历史', () => {
  const d = blobDoc(),
    ctx = toolContext(d),
    tool = new MagicWandTool();
  tool.pointerDown(pointer(1, 1), ctx);
  tool.pointerMove(pointer(240, 1));
  expect(tool.selectionPreview()?.selection?.contains(7, 7)).toBe(true);
  expect(d.history.undoCount).toBe(0);
  tool.pointerUp(pointer(4, 1), ctx);
  expect(d.selection?.contains(7, 7)).toBe(false);
  tool.pointerDown(pointer(7, 7), ctx);
  tool.pointerCancel();
  expect(d.history.undoCount).toBe(1);
});
it('按合成画面在活动层外取样，支持扩展且不受原选区限制', () => {
  const d = blobDoc(),
    src = blobDoc(),
    tool = new MagicWandTool();
  d.activeLayer!.x = 5;
  const ctx = toolContext(d, { composite: () => src.activeLayer!.surface });
  ctx.options.magicWand.allLayers = true;
  ctx.options.magicWand.expand = 1;
  d.setSelection(Selection.fromRect(8, 8, { x: 6, y: 6, width: 1, height: 1 }));
  tool.pointerDown(pointer(1, 1), ctx);
  tool.pointerUp(pointer(1, 1), ctx);
  expect(d.selection?.bounds).toEqual({ x: 0, y: 0, width: 4, height: 4 });
});

it('魔棒只在启用消除锯齿时为近色边缘保留部分权重', () => {
  const d = blobDoc(),
    ctx = toolContext(d),
    tool = new MagicWandTool();
  writePixels(
    d.activeLayer!.surface,
    { data: new Uint8ClampedArray([207, 0, 0, 255]), width: 1, height: 1 },
    3,
    1,
  );
  for (const enabled of [true, false]) {
    ctx.options.magicWand.antiAlias = enabled;
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerUp(pointer(1, 1), ctx);
    expect(d.selection?.valueAt(3, 1)).toBe(enabled ? 191 : 0);
  }
});
