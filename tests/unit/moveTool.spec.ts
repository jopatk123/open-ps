// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { LivePaint } from '../../src/document/ops/compositeLayers';
import { Compositor } from '../../src/canvas/Compositor';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { Selection } from '../../src/document/Selection';
import { fillSurface, get2d, readPixels, writePixels } from '../../src/document/surface';
import { setLayerSelection } from '../../src/document/layerSelection';
import { RGBA_WHITE } from '../../src/lib/color';
import { MoveTool } from '../../src/tools/move/MoveTool';
import type { Document } from '../../src/document/Document';
import type { ToolContext } from '../../src/tools/Tool';
import { pointer, toolContext } from './toolContext';

function ctxAt1x(d: Document, extra: Partial<ToolContext> = {}): ToolContext {
  const ctx = toolContext(d, extra);
  ctx.viewport.state.zoom = 1;
  return ctx;
}

describe('移动工具', () => {
  it('无选区时拖动图层偏移，松手一步撤销', () => {
    const d = createDocument({
      name: 't',
      width: 64,
      height: 64,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const layer = d.activeLayer!;
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerMove(pointer(20, 25), ctx);
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
    tool.deactivate(ctx);
    tool.pointerUp(pointer(20, 25), ctx);
    expect(d.history.canUndo).toBe(false);
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerUp(pointer(20, 25), ctx);
    expect(layer.x).toBe(19);
    expect(layer.y).toBe(24);
    expect(d.history.undoLabel).toBe('移动');
    d.undo();
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
  });

  it('有选区时抬起像素并平移选区', () => {
    const d = createDocument({
      name: 't',
      width: 64,
      height: 64,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const layer = d.activeLayer!;
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([0, 255, 0, 255]), width: 1, height: 1 },
      20,
      20,
    );
    d.setSelection(Selection.fromRect(64, 64, { x: 20, y: 20, width: 1, height: 1 }));
    const tool = new MoveTool();
    const compositor = new Compositor(d);
    const source = { x: 20, y: 20, width: 1, height: 1 };
    const target = { ...source, x: 30, y: 28 };
    const green = [0, 255, 0, 255];
    let live: LivePaint | null = null;
    const ctx = ctxAt1x(d, {
      setLivePaint(paint) {
        live = paint;
      },
    });
    tool.pointerDown(pointer(20, 20), ctx);
    tool.pointerMove(pointer(30, 28), ctx);
    expect([...readPixels(compositor.composite(), source).data]).toEqual(green);
    const preview = compositor.compositeLive(live!)!;
    expect([...readPixels(preview.surface, { ...source, x: 0, y: 0 }).data]).toEqual([0, 0, 0, 0]);
    expect([...readPixels(preview.surface, { ...target, x: 10, y: 8 }).data]).toEqual(green);
    tool.pointerUp(pointer(30, 28), ctx);
    expect(live).toBeNull();
    compositor.dispose();
    expect([
      ...readPixels(layer.surface, { x: 20, y: 20, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 0, 0, 0]);
    expect([
      ...readPixels(layer.surface, { x: 30, y: 28, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 255, 0, 255]);
    expect(d.selection?.bounds).toEqual({ x: 30, y: 28, width: 1, height: 1 });
    d.undo();
    expect([
      ...readPixels(layer.surface, { x: 20, y: 20, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 255, 0, 255]);
  });

  it('方向键微移图层且不吸附', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const layer = d.activeLayer!;
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    const ev = { code: 'ArrowRight', shiftKey: true } as KeyboardEvent;
    expect(tool.keyDown(ev, ctx)).toBe(true);
    expect(layer.x).toBe(10);
    fillSurface(layer.surface, RGBA_WHITE);
  });

  it('内容外边界靠近画布边缘时吸附', () => {
    const d = createDocument({
      name: 't',
      width: 32,
      height: 24,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const layer = new Layer({ name: '小', width: 6, height: 4, x: 10, y: 8 });
    fillSurface(layer.surface, RGBA_WHITE);
    d.insertLayer(layer, 1);
    d.setActiveLayer(layer.id);
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(12, 10), ctx);
    tool.pointerUp(pointer(5, 4), ctx);
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
  });

  it('吸附使用内容盒而不是图层表面', () => {
    const d = createDocument({
      name: 't',
      width: 32,
      height: 24,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const layer = new Layer({ name: '内', width: 8, height: 8, x: 0, y: 0 });
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([255, 255, 255, 255]), width: 1, height: 1 },
      3,
      3,
    );
    d.insertLayer(layer, 1);
    d.setActiveLayer(layer.id);
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(3, 3), ctx);
    tool.pointerUp(pointer(2, 3), ctx);
    expect(layer.x).toBe(-3);
    expect(layer.y).toBe(-3);
  });

  it('关闭吸附或空层不吸附', () => {
    const d = createDocument({
      name: 't',
      width: 32,
      height: 24,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const layer = new Layer({ name: '空', width: 6, height: 4, x: 10, y: 8 });
    d.insertLayer(layer, 1);
    d.setActiveLayer(layer.id);
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(12, 10), ctx);
    tool.pointerUp(pointer(5, 4), ctx);
    expect({ x: layer.x, y: layer.y }).toEqual({ x: 3, y: 2 });
    ctx.options.move.snap = false;
    fillSurface(layer.surface, RGBA_WHITE);
    tool.pointerDown(pointer(5, 4), ctx);
    tool.pointerUp(pointer(0, 0), ctx);
    expect({ x: layer.x, y: layer.y }).toEqual({ x: -2, y: -2 });
  });

  it('单击、方向键和关闭吸附的拖动均跳过内容边界扫描', ({ onTestFinished }) => {
    const d = createDocument({
      name: 't',
      width: 32,
      height: 24,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const read = vi.spyOn(Object.getPrototypeOf(get2d(d.activeLayer!.surface)), 'getImageData');
    onTestFinished(() => {
      read.mockRestore();
    });
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    const start = pointer(12, 10);
    const end = pointer(15, 14);
    tool.pointerDown(start, ctx);
    tool.pointerUp(start, ctx);
    tool.keyDown({ code: 'ArrowRight' } as KeyboardEvent, ctx);
    ctx.options.move.snap = false;
    tool.pointerDown(start, ctx);
    tool.pointerMove(end, ctx);
    tool.pointerUp(end, ctx);
    expect(read).not.toHaveBeenCalled();

    ctx.options.move.snap = true;
    tool.pointerDown(start, ctx);
    tool.pointerMove(end, ctx);
    tool.pointerUp(end, ctx);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('在边缘附近单击不会移动图层或写入历史', () => {
    const d = createDocument({
      name: 't',
      width: 32,
      height: 24,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const layer = new Layer({ name: '小', width: 6, height: 4, x: 3, y: 4 });
    d.insertLayer(layer, 1);
    d.setActiveLayer(layer.id);
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(5, 6), ctx);
    tool.pointerUp(pointer(5, 6), ctx);
    expect({ x: layer.x, y: layer.y }).toEqual({ x: 3, y: 4 });
    expect(d.history.canUndo).toBe(false);
  });

  it('选区跨出图层时按选框边缘吸附', () => {
    const d = createDocument({
      name: 't',
      width: 64,
      height: 64,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const layer = new Layer({ name: '小', width: 40, height: 40, x: 10, y: 10 });
    fillSurface(layer.surface, RGBA_WHITE);
    d.insertLayer(layer, 1);
    d.setActiveLayer(layer.id);
    d.setSelection(Selection.fromRect(64, 64, { x: 8, y: 20, width: 16, height: 12 }));
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(20, 22), ctx);
    tool.pointerUp(pointer(15, 22), ctx);
    expect(d.selection?.bounds).toEqual({ x: 0, y: 20, width: 14, height: 12 });
  });

  it('开启自动选择时点到上层内容则选中并拖动该层，点击不入历史', () => {
    const d = createDocument({
      name: 't',
      width: 64,
      height: 64,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const overlay = new Layer({ name: '上', width: 4, height: 4, x: 20, y: 20 });
    writePixels(
      overlay.surface,
      { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1 },
      0,
      0,
    );
    d.insertLayer(overlay, 1);
    expect(d.activeLayer?.name).toBe('背景');
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    ctx.options.move.autoSelect = true;
    tool.pointerDown(pointer(20, 20), ctx);
    expect(d.activeLayer).toBe(overlay);
    expect(d.history.canUndo).toBe(false);
    tool.pointerUp(pointer(26, 24), ctx);
    expect(overlay.x).toBe(26);
    expect(overlay.y).toBe(24);
    expect(d.layers[0]!.x).toBe(0);
    expect(d.history.undoLabel).toBe('移动');
  });

  it('开启自动选择时点空白不改变当前层也不启动拖动', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const overlay = new Layer({ name: '上', width: 2, height: 2, x: 0, y: 0 });
    writePixels(
      overlay.surface,
      { data: new Uint8ClampedArray([0, 0, 255, 255]), width: 1, height: 1 },
      0,
      0,
    );
    d.insertLayer(overlay, 1);
    d.setActiveLayer(overlay.id);
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    ctx.options.move.autoSelect = true;
    tool.pointerDown(pointer(5, 5), ctx);
    tool.pointerUp(pointer(7, 6), ctx);
    expect(d.activeLayer).toBe(overlay);
    expect({ x: overlay.x, y: overlay.y }).toEqual({ x: 0, y: 0 });
    expect(d.history.canUndo).toBe(false);
  });

  it('有像素选区时自动选择不换层，仍移动当前层选区内像素', () => {
    const d = createDocument({
      name: 't',
      width: 64,
      height: 64,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const base = d.activeLayer!;
    writePixels(
      base.surface,
      { data: new Uint8ClampedArray([0, 255, 0, 255]), width: 1, height: 1 },
      20,
      20,
    );
    const overlay = new Layer({ name: '上', width: 4, height: 4, x: 40, y: 40 });
    writePixels(
      overlay.surface,
      { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1 },
      0,
      0,
    );
    d.insertLayer(overlay, 1);
    d.setActiveLayer(base.id);
    d.setSelection(Selection.fromRect(64, 64, { x: 20, y: 20, width: 1, height: 1 }));
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    ctx.options.move.autoSelect = true;
    tool.pointerDown(pointer(40, 40), ctx);
    tool.pointerUp(pointer(46, 44), ctx);
    expect(d.activeLayer).toBe(base);
    expect(overlay.x).toBe(40);
    expect([
      ...readPixels(base.surface, { x: 26, y: 24, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 255, 0, 255]);
  });

  it('无选区时多选图层共用同一位移并一步撤销', () => {
    const d = createDocument({
      name: 't',
      width: 64,
      height: 64,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const a = new Layer({ name: 'A', width: 4, height: 4, x: 20, y: 18 });
    const b = new Layer({ name: 'B', width: 4, height: 4, x: 14, y: 12 });
    d.insertLayer(a, 1);
    d.insertLayer(b, 2);
    d.setActiveLayer(b.id);
    setLayerSelection(d, [a.id, b.id], b.id);
    const tool = new MoveTool();
    const ctx = ctxAt1x(d);
    tool.pointerDown(pointer(14, 12), ctx);
    tool.pointerUp(pointer(19, 16), ctx);
    expect({ x: b.x, y: b.y }).toEqual({ x: 19, y: 16 });
    expect({ x: a.x, y: a.y }).toEqual({ x: 25, y: 22 });
    expect(d.history.undoCount).toBe(1);
    d.undo();
    expect({ x: b.x, y: b.y }).toEqual({ x: 14, y: 12 });
    expect({ x: a.x, y: a.y }).toEqual({ x: 20, y: 18 });
  });
});
