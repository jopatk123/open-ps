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

function penContext(d: ReturnType<typeof doc>) {
  const ctx = toolContext(d);
  // pointer() 的屏幕坐标与文档坐标一致，避免小画布自动缩放。
  Object.assign(ctx.viewport.state, { zoom: 1, panX: 0, panY: 0 });
  return ctx;
}

function click(tool: PenTool, e: ReturnType<typeof pointer>, ctx: ReturnType<typeof toolContext>) {
  tool.pointerDown(e, ctx);
  tool.pointerUp(e, ctx);
}

describe('钢笔工具', () => {
  it('三点 Enter 转为选区，可撤销', () => {
    const d = doc();
    const ctx = penContext(d);
    const tool = new PenTool();
    click(tool, pointer(2, 2), ctx);
    click(tool, pointer(12, 2), ctx);
    expect(tool.canCommit()).toBe(false);
    click(tool, pointer(2, 12), ctx);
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
    const ctx = penContext(d);
    const tool = new PenTool();
    click(tool, pointer(2, 2), ctx);
    click(tool, pointer(12, 2), ctx);
    click(tool, pointer(12, 12), ctx);
    const start = ctx.viewport.toScreen({ x: 2, y: 2 });
    click(tool, pointer(2, 2, { screen: start }), ctx);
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
    const ctx = penContext(d);
    const tool = new PenTool();
    click(tool, pointer(10, 10), ctx);
    click(tool, pointer(18, 10), ctx);
    click(tool, pointer(10, 18), ctx);
    tool.keyDown({ code: 'Enter', shiftKey: true, altKey: false } as KeyboardEvent, ctx);
    expect(d.selection?.contains(1, 1)).toBe(true);
    expect(d.selection?.contains(12, 12)).toBe(true);
  });

  it('Ctrl+Enter 按替换模式建立选区', () => {
    const d = doc();
    d.selection = Selection.fromRect(20, 20, { x: 0, y: 0, width: 6, height: 6 });
    const ctx = penContext(d);
    const tool = new PenTool();
    click(tool, pointer(10, 2), ctx);
    click(tool, pointer(18, 2), ctx);
    click(tool, pointer(10, 10), ctx);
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
    const ctx = penContext(d);
    const tool = new PenTool();
    click(tool, pointer(-12, -12), ctx);
    click(tool, pointer(-2, -12), ctx);
    click(tool, pointer(-12, -2), ctx);
    expect(
      tool.keyDown({ code: 'Enter', shiftKey: true, altKey: true } as KeyboardEvent, ctx),
    ).toBe(true);
    expect(d.selection).toBeNull();
    d.undo();
    expect(d.selection).toBe(original);
  });

  it('不同文档保留独立路径', () => {
    const a = doc();
    const b = doc();
    const tool = new PenTool();
    click(tool, pointer(2, 2), penContext(a));
    click(tool, pointer(8, 2), penContext(a));
    expect(tool.hasPath()).toBe(true);
    click(tool, pointer(4, 4), penContext(b));
    expect(tool.canCommit()).toBe(false);
    expect(tool.hasPath()).toBe(true);
    tool.activate(penContext(a));
    expect(a.workPath?.anchors).toHaveLength(2);
    expect(b.workPath?.anchors).toHaveLength(1);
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

it('拖动生成对称柄，移动锚点只记一步历史，取消拖动恢复原路径', () => {
  const d = doc(200, 200),
    ctx = penContext(d),
    tool = new PenTool();
  tool.pointerDown(pointer(40, 40), ctx);
  tool.pointerUp(pointer(60, 50), ctx);
  const before = d.workPath;
  expect(before?.anchors[0]?.inHandle).toEqual({ x: 20, y: 30 });
  tool.pointerDown(pointer(40, 40), ctx);
  tool.pointerMove(pointer(51, 61), ctx);
  tool.pointerUp(pointer(50, 60), ctx);
  expect(d.workPath?.anchors[0]?.outHandle).toEqual({ x: 70, y: 70 });
  d.undo();
  tool.sync(ctx);
  expect(d.workPath).toBe(before);
  tool.pointerDown(pointer(40, 40), ctx);
  tool.pointerCancel(ctx);
  expect(d.workPath).toBe(before);
  d.redo();
  expect(d.workPath?.anchors[0]?.point).toEqual({ x: 50, y: 60 });
});

it('曲线中点插点保留两侧切线，闭合后仍能微调和删点', () => {
  const d = doc(200, 200),
    ctx = penContext(d),
    tool = new PenTool();
  tool.pointerDown(pointer(20, 80), ctx);
  tool.pointerUp(pointer(20, 40), ctx);
  tool.pointerDown(pointer(100, 80), ctx);
  tool.pointerUp(pointer(100, 120), ctx);
  click(tool, pointer(60, 50), ctx);
  expect(d.workPath?.anchors[1]).toEqual({
    point: { x: 60, y: 50 },
    inHandle: { x: 40, y: 50 },
    outHandle: { x: 80, y: 50 },
  });
  click(tool, pointer(20, 80), ctx);
  expect(d.workPath?.closed).toBe(true);
  click(tool, pointer(60, 50), ctx);
  tool.keyDown({ code: 'ArrowRight', shiftKey: true } as KeyboardEvent, ctx);
  expect(d.workPath?.anchors[1]?.point.x).toBe(70);
  tool.keyDown({ code: 'Delete' } as KeyboardEvent, ctx);
  expect(d.workPath?.anchors).toHaveLength(2);
  expect(d.workPath?.closed).toBe(false);
});

it('抗锯齿保留斜边灰度，关闭后按像素中心取样，羽化独立生效', () => {
  const d = doc(60, 60),
    ctx = penContext(d),
    tool = new PenTool();
  click(tool, pointer(5, 5), ctx);
  click(tool, pointer(45, 5), ctx);
  click(tool, pointer(5, 45), ctx);
  const smooth = tool.selection(ctx)!;
  expect(smooth.valueAt(24, 25)).toBe(96);
  expect(smooth.valueAt(20, 20)).toBe(255);
  ctx.options.pen.antiAlias = false;
  expect(tool.selection(ctx)!.valueAt(24, 25)).toBe(0);
  ctx.options.pen.feather = 3;
  expect(tool.selection(ctx)!.valueAt(24, 25)).toBeGreaterThan(0);
});

it('选项栏按添加模式提交后可恢复曲线，切换工具和缩放不改变轮廓', () => {
  const d = doc(160, 160),
    ctx = penContext(d),
    tool = new PenTool();
  d.selection = Selection.fromRect(160, 160, { x: 0, y: 0, width: 5, height: 5 });
  ctx.options.pen.mode = 'add';
  click(tool, pointer(20, 80), ctx);
  tool.pointerDown(pointer(100, 80), ctx);
  tool.pointerUp(pointer(100, 140), ctx);
  click(tool, pointer(100, 150), ctx);
  const before = tool.selection(ctx)!;
  expect(before.contains(80, 70)).toBe(true);
  tool.deactivate(ctx);
  tool.activate(ctx);
  ctx.viewport.state.zoom = 4;
  expect(tool.selection(ctx)?.equals(before)).toBe(true);
  tool.commitSession(ctx);
  expect(d.selection?.contains(2, 2)).toBe(true);
  expect(d.selection?.contains(80, 70)).toBe(true);
  expect(tool.hasPath()).toBe(false);
  tool.resume(ctx);
  expect(tool.selection(ctx)?.equals(before)).toBe(true);
});

it('Alt 拖动锚点拉出对称柄，Alt 拖动方向柄只调单侧，Shift 锁定角度', () => {
  const d = doc(200, 200),
    ctx = penContext(d),
    tool = new PenTool();
  click(tool, pointer(60, 60), ctx);
  tool.pointerDown(pointer(60, 60, { alt: true }), ctx);
  tool.pointerUp(pointer(90, 60, { alt: true }), ctx);
  expect(d.workPath?.anchors[0]?.inHandle).toEqual({ x: 30, y: 60 });
  tool.pointerDown(pointer(90, 60, { alt: true }), ctx);
  tool.pointerUp(pointer(100, 63, { alt: true, shift: true }), ctx);
  expect(d.workPath?.anchors[0]?.outHandle?.y).toBe(60);
  expect(d.workPath?.anchors[0]?.inHandle).toEqual({ x: 30, y: 60 });
  click(tool, pointer(60, 60, { alt: true }), ctx);
  expect(d.workPath?.anchors[0]?.inHandle).toBeNull();
  expect(d.workPath?.anchors[0]?.outHandle).toBeNull();
});
