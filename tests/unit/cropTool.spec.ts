// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { RGBA_WHITE } from '../../src/lib/color';
import { CropTool } from '../../src/tools/crop/CropTool';
import { ToolManager } from '../../src/tools/ToolManager';
import { pointer, toolContext } from './toolContext';

function doc() {
  return createDocument({
    name: 't',
    width: 20,
    height: 20,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}

describe('裁剪工具', () => {
  it('拖出裁剪框后 Enter 提交、Esc 取消', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new CropTool();
    tool.pointerDown(pointer(2, 2), ctx);
    tool.pointerMove(pointer(10, 8), ctx);
    tool.pointerUp(pointer(10, 8), ctx);
    expect(tool.hasFrame()).toBe(true);

    expect(tool.keyDown({ code: 'Escape' } as KeyboardEvent, ctx)).toBe(true);
    expect(tool.hasFrame()).toBe(false);
    expect(d.width).toBe(20);

    tool.pointerDown(pointer(2, 2), ctx);
    tool.pointerUp(pointer(10, 8), ctx);
    expect(tool.keyDown({ code: 'Enter' } as KeyboardEvent, ctx)).toBe(true);
    expect(d.width).toBe(8);
    expect(d.height).toBe(6);
    d.undo();
    expect(d.width).toBe(20);
  });

  it('抓手平移被中断时不会丢掉裁剪框', () => {
    const d = doc();
    const ctx = toolContext(d);
    const manager = new ToolManager();
    manager.setActive('crop', ctx);
    manager.pointerDown(1, pointer(2, 2), ctx);
    manager.pointerMove(1, pointer(10, 8), ctx);
    manager.pointerUp(1, pointer(10, 8), ctx);
    ctx.spaceDown = true;
    expect(manager.pointerDown(2, pointer(0, 0), ctx)).toBe(true);
    manager.pointerCancel(2, ctx);
    expect(manager.keyDown({ code: 'Enter' } as KeyboardEvent, ctx)).toBe(true);
    expect(d.width).toBe(8);
    expect(d.height).toBe(6);
  });

  it('指针中断时保留已拖出的裁剪框', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new CropTool();
    tool.pointerDown(pointer(2, 2), ctx);
    tool.pointerMove(pointer(10, 8), ctx);
    tool.pointerCancel(ctx);
    expect(tool.hasFrame()).toBe(true);
    expect(tool.busy()).toBe(false);
    expect(tool.keyDown({ code: 'Enter' } as KeyboardEvent, ctx)).toBe(true);
    expect(d.width).toBe(8);
    expect(d.height).toBe(6);
  });

  it('手柄可调整裁剪框', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new CropTool();
    tool.pointerDown(pointer(2, 2), ctx);
    tool.pointerUp(pointer(10, 10), ctx);
    const se = ctx.viewport.toScreen({ x: 10, y: 10 });
    const next = ctx.viewport.toScreen({ x: 12, y: 14 });
    tool.pointerDown(pointer(10, 10, { screen: se }), ctx);
    tool.pointerMove(pointer(12, 14, { screen: next }), ctx);
    tool.pointerUp(pointer(12, 14, { screen: next }), ctx);
    tool.commit(ctx);
    expect(d.width).toBe(10);
    expect(d.height).toBe(12);
  });
});
it('从右下反向裁剪，触及画布边缘仍按比例约束', () => {
  const d = doc(),
    ctx = toolContext(d),
    tool = new CropTool();
  ctx.options.cropRatio = 4 / 3;
  tool.pointerDown(pointer(16, 18), ctx);
  tool.pointerUp(pointer(-10, 9), ctx);
  tool.commit(ctx);
  expect([d.width, d.height]).toEqual([16, 12]);
});
