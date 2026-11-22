// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { RGBA_WHITE } from '../../src/lib/color';
import { PenTool, modeFromMods } from '../../src/tools/pen/PenTool';
import { straightAnchor } from '../../src/tools/pen/path';
import { pointer, toolContext } from './toolContext';

function doc(w = 20, h = 20) {
  return createDocument({
    name: 't',
    width: w,
    height: h,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}

describe('多边形选区', () => {
  it('fromPolygon 以像素中心判断内部', () => {
    const sel = Selection.fromPolygon(10, 10, [
      { x: 1, y: 1 },
      { x: 8, y: 1 },
      { x: 1, y: 8 },
    ]);
    expect(sel.contains(2, 2)).toBe(true);
    expect(sel.contains(3, 3)).toBe(true);
    expect(sel.contains(2, 4)).toBe(true);
    expect(sel.contains(8, 8)).toBe(false);
    expect(sel.contains(0, 0)).toBe(false);
    expect(
      Selection.fromPolygon(4, 4, [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
      ]).isEmpty(),
    ).toBe(true);
  });

  it('斜向共线的锚点不会留下落在边上的像素', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 11, y: 11 },
    ];
    expect(Selection.fromPolygon(12, 12, points).isEmpty()).toBe(true);
    expect(Selection.fromPolygon(12, 12, points.reverse()).isEmpty()).toBe(true);
  });
});

describe('钢笔工具', () => {
  it('三点 Enter 转为选区，可撤销', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new PenTool();
    tool.pointerDown(pointer(2, 2), ctx);
    tool.pointerDown(pointer(12, 2), ctx);
    expect(tool.canCommit()).toBe(false);
    tool.pointerDown(pointer(2, 12), ctx);
    expect(tool.canCommit()).toBe(true);
    expect(
      tool.keyDown({ code: 'Enter', shiftKey: false, altKey: false } as KeyboardEvent, ctx),
    ).toBe(true);
    expect(d.selection?.contains(4, 4)).toBe(true);
    expect(d.selection?.contains(18, 18)).toBe(false);
    expect(tool.hasPath()).toBe(false);
    d.undo();
    expect(d.selection).toBeNull();
  });

  it('单击起点闭合；Backspace 删点；Esc 放弃', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new PenTool();
    tool.pointerDown(pointer(2, 2), ctx);
    tool.pointerDown(pointer(12, 2), ctx);
    tool.pointerDown(pointer(12, 12), ctx);
    const start = ctx.viewport.toScreen({ x: 2, y: 2 });
    tool.pointerDown(pointer(2, 2, { screen: start }), ctx);
    expect(tool.hasPath()).toBe(true);
    expect(tool.keyDown({ code: 'Backspace' } as KeyboardEvent, ctx)).toBe(true);
    expect(tool.canCommit()).toBe(true);
    expect(tool.hasPath()).toBe(true);
    expect(tool.keyDown({ code: 'Backspace' } as KeyboardEvent, ctx)).toBe(true);
    expect(tool.canCommit()).toBe(false);
    expect(tool.keyDown({ code: 'Escape' } as KeyboardEvent, ctx)).toBe(true);
    expect(tool.hasPath()).toBe(false);
    expect(d.selection).toBeNull();
  });

  it('Shift 提交按添加模式合并选区', () => {
    const d = doc();
    d.selection = Selection.fromRect(20, 20, { x: 0, y: 0, width: 4, height: 4 });
    const ctx = toolContext(d);
    const tool = new PenTool();
    tool.pointerDown(pointer(10, 10), ctx);
    tool.pointerDown(pointer(18, 10), ctx);
    tool.pointerDown(pointer(10, 18), ctx);
    tool.keyDown({ code: 'Enter', shiftKey: true, altKey: false } as KeyboardEvent, ctx);
    expect(d.selection?.contains(1, 1)).toBe(true);
    expect(d.selection?.contains(12, 12)).toBe(true);
  });

  it('Ctrl+Enter 按替换模式建立选区', () => {
    const d = doc();
    d.selection = Selection.fromRect(20, 20, { x: 0, y: 0, width: 6, height: 6 });
    const ctx = toolContext(d);
    const tool = new PenTool();
    tool.pointerDown(pointer(10, 2), ctx);
    tool.pointerDown(pointer(18, 2), ctx);
    tool.pointerDown(pointer(10, 10), ctx);
    expect(
      tool.keyDown(
        { code: 'Enter', ctrlKey: true, shiftKey: false, altKey: false } as KeyboardEvent,
        ctx,
      ),
    ).toBe(true);
    expect(d.selection?.contains(1, 1)).toBe(false);
    expect(d.selection?.contains(12, 4)).toBe(true);
  });

  it('交叉模式用画布外路径提交时清除原选区，可撤销', () => {
    const d = doc();
    const original = Selection.fromRect(20, 20, { x: 0, y: 0, width: 6, height: 6 });
    d.selection = original;
    const ctx = toolContext(d);
    const tool = new PenTool();
    tool.pointerDown(pointer(-12, -12), ctx);
    tool.pointerDown(pointer(-2, -12), ctx);
    tool.pointerDown(pointer(-12, -2), ctx);
    expect(
      tool.keyDown({ code: 'Enter', shiftKey: true, altKey: true } as KeyboardEvent, ctx),
    ).toBe(true);
    expect(d.selection).toBeNull();
    d.undo();
    expect(d.selection).toBe(original);
  });

  it('切换文档时丢弃未完成路径', () => {
    const a = doc();
    const b = doc();
    const tool = new PenTool();
    tool.pointerDown(pointer(2, 2), toolContext(a));
    tool.pointerDown(pointer(8, 2), toolContext(a));
    expect(tool.hasPath()).toBe(true);
    tool.pointerDown(pointer(4, 4), toolContext(b));
    expect(tool.canCommit()).toBe(false);
    expect(tool.hasPath()).toBe(true);
  });
});

describe('钢笔辅助', () => {
  it('修饰键对应选区模式，直线锚点无控制柄', () => {
    expect(modeFromMods(false, false)).toBe('replace');
    expect(modeFromMods(true, false)).toBe('add');
    expect(modeFromMods(false, true)).toBe('subtract');
    expect(modeFromMods(true, true)).toBe('intersect');
    const a = straightAnchor({ x: 1, y: 2 });
    expect(a.inHandle).toBeNull();
    expect(a.outHandle).toBeNull();
  });
});
