// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LivePaint } from '../../src/document/ops/compositeLayers';
import { Compositor } from '../../src/canvas/Compositor';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { freeTransformCommand } from '../../src/document/ops/transform';
import { Selection } from '../../src/document/Selection';
import { readPixels, writePixels } from '../../src/document/surface';
import { boxFromRect } from '../../src/lib/affine';
import { RGBA_WHITE } from '../../src/lib/color';
import { ToolManager } from '../../src/tools/ToolManager';
import { pointer, toolContext } from './toolContext';

function solidDoc(width = 8, height = 8) {
  const d = createDocument({
    name: 't',
    width,
    height,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: { r: 255, g: 0, b: 0, a: 255 },
  });
  return d;
}

describe('自由变换提交', () => {
  it('整层整数平移只改偏移，一步撤销', () => {
    const d = solidDoc();
    const layer = d.activeLayer!;
    const source = readPixels(layer.surface, {
      x: 0,
      y: 0,
      width: layer.surface.width,
      height: layer.surface.height,
    });
    const srcRect = { x: 0, y: 0, width: 8, height: 8 };
    const cmd = freeTransformCommand({
      layer,
      source,
      sourceRect: srcRect,
      box: { ...boxFromRect(srcRect), cx: 6, cy: 5 },
      selection: null,
      label: '自由变换',
    });
    expect(cmd).not.toBeNull();
    d.execute(cmd!);
    expect(layer.x).toBe(2);
    expect(layer.y).toBe(1);
    expect(layer.surface.width).toBe(8);
    d.undo();
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
  });

  it('整层放大重采样，中心颜色保持', () => {
    const d = solidDoc(4, 4);
    const layer = d.activeLayer!;
    const srcRect = { x: 0, y: 0, width: 4, height: 4 };
    const source = readPixels(layer.surface, srcRect);
    const box = { cx: 2, cy: 2, width: 8, height: 8, rotation: 0 };
    d.execute(
      freeTransformCommand({
        layer,
        source,
        sourceRect: srcRect,
        box,
        selection: null,
        label: '自由变换',
      })!,
    );
    expect(layer.x).toBe(-2);
    expect(layer.y).toBe(-2);
    expect(layer.surface.width).toBe(8);
    expect(layer.surface.height).toBe(8);
    expect([...readPixels(layer.surface, { x: 3, y: 3, width: 1, height: 1 }).data]).toEqual([
      255, 0, 0, 255,
    ]);
    d.undo();
    expect(layer.surface.width).toBe(4);
    expect(layer.x).toBe(0);
  });

  it('白色蒙版保持整层仿射采样产生的边缘透明度', () => {
    const d = solidDoc(8, 8);
    const layer = d.activeLayer!;
    const sourceRect = { x: 0, y: 0, width: 8, height: 8 };
    const opts = {
      layer,
      source: readPixels(layer.surface, sourceRect),
      sourceRect,
      box: { cx: 4, cy: 4, width: 6, height: 6, rotation: Math.PI / 4 },
      selection: null,
      label: '自由变换',
    };
    const compositor = new Compositor(d);
    d.execute(freeTransformCommand(opts)!);
    const plain = readPixels(compositor.composite(), sourceRect);
    d.undo();
    layer.mask = new Uint8Array(64).fill(255);
    d.execute(freeTransformCommand(opts)!);
    expect(readPixels(compositor.composite(), sourceRect).data).toEqual(plain.data);
    compositor.dispose();
  });

  it('有选区时抬起像素并变换选区', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const layer = d.activeLayer!;
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([0, 255, 0, 255]), width: 1, height: 1 },
      1,
      1,
    );
    const selection = Selection.fromRect(8, 8, { x: 1, y: 1, width: 1, height: 1 });
    d.setSelection(selection);
    const sourceRect = { x: 1, y: 1, width: 1, height: 1 };
    const source = readPixels(layer.surface, { x: 1, y: 1, width: 1, height: 1 });
    d.execute(
      freeTransformCommand({
        layer,
        source,
        sourceRect,
        box: { ...boxFromRect(sourceRect), cx: 4.5, cy: 2.5 },
        selection,
        label: '自由变换',
      })!,
    );
    expect([...readPixels(layer.surface, { x: 1, y: 1, width: 1, height: 1 }).data]).toEqual([
      0, 0, 0, 0,
    ]);
    expect([...readPixels(layer.surface, { x: 4, y: 2, width: 1, height: 1 }).data]).toEqual([
      0, 255, 0, 255,
    ]);
    expect(d.selection?.contains(4, 2)).toBe(true);
    expect(d.selection?.contains(1, 1)).toBe(false);
  });
});

describe('自由变换模式', () => {
  it('羽化选区拖回原位时恢复原始预览，提交不改变历史', () => {
    const doc = solidDoc(32, 32);
    const mask = new Uint8Array(32 * 32);
    mask.fill(128);
    doc.setSelection(Selection.fromMask(32, 32, mask));
    const manager = new ToolManager();
    let live: LivePaint | null = null;
    const ctx = toolContext(doc, { setLivePaint: (paint) => (live = paint) });
    ctx.viewport.setZoomPercent(100);
    const at = (x: number, y: number) => pointer(x, y, { screen: ctx.viewport.toScreen({ x, y }) });

    expect(manager.beginTransform(ctx)).toBe(true);
    expect(manager.pointerDown(1, at(16, 16), ctx)).toBe(true);
    manager.pointerMove(1, at(18, 16), ctx);
    expect(live).not.toBeNull();
    manager.pointerUp(1, at(16, 16), ctx);
    expect(live).toBeNull();
    manager.commitMode(ctx);
    expect(doc.history.undoCount).toBe(0);
  });

  it.each([false, true])('跨出图层边界的选区平移与预览一致，并可撤销重做（蒙版：%s）', (masked) => {
    const d = solidDoc(64, 64);
    const layer = d.activeLayer!;
    layer.surface = new Layer({
      name: '局部图层',
      width: 16,
      height: 16,
      fill: RGBA_WHITE,
    }).surface;
    layer.x = 8;
    layer.y = 8;
    if (masked) layer.mask = new Uint8Array(16 * 16).fill(128);
    const selection = Selection.fromRect(64, 64, { x: 4, y: 8, width: 16, height: 16 });
    d.setSelection(selection);
    const manager = new ToolManager();
    const compositor = new Compositor(d);
    let live: LivePaint | null = null;
    const ctx = toolContext(d, {
      setLivePaint: (paint) => {
        live = paint;
      },
    });
    ctx.viewport.setZoomPercent(100);
    manager.beginTransform(ctx);
    const at = (x: number, y: number) => pointer(x, y, { screen: ctx.viewport.toScreen({ x, y }) });
    expect(manager.cursor({ ...ctx, hover: { x: 12, y: 16 } })).toBe('move');
    expect(manager.pointerDown(1, at(12, 16), ctx)).toBe(true);
    manager.pointerUp(1, at(32, 16), ctx);
    const preview = compositor.compositeLive(live!)!;
    const previewPixels = readPixels(preview.surface, { ...preview.rect, x: 0, y: 0 }).data;
    manager.commitMode(ctx);
    expect(readPixels(compositor.composite(), preview.rect).data).toEqual(previewPixels);
    expect(readPixels(compositor.composite(), { x: 32, y: 16, width: 1, height: 1 }).data[3]).toBe(
      255,
    );
    expect(d.selection?.bounds).toEqual({ ...selection.bounds, x: 24 });
    expect(layer.x + layer.surface.width).toBe(40);
    d.undo();
    expect(layer.surface.width).toBe(16);
    if (masked) expect(layer.mask).toEqual(new Uint8Array(16 * 16).fill(128));
    expect(d.selection).toBe(selection);
    d.redo();
    expect(readPixels(compositor.composite(), preview.rect).data).toEqual(previewPixels);
    compositor.dispose();
  });

  it('在手柄边缘点按时保持原尺寸和历史', () => {
    const d = solidDoc(32, 32);
    const manager = new ToolManager();
    const ctx = toolContext(d);
    ctx.viewport.setZoomPercent(100);
    manager.beginTransform(ctx);
    const hit = { x: 30, y: 30 };
    const event = pointer(hit.x, hit.y, { screen: ctx.viewport.toScreen(hit) });
    expect(manager.cursor({ ...ctx, hover: hit })).toBe('nwse-resize');
    expect(manager.pointerDown(1, event, ctx)).toBe(true);
    manager.pointerUp(1, event, ctx);
    manager.commitMode(ctx);
    expect(d.activeLayer?.surface.width).toBe(32);
    expect(d.history.undoCount).toBe(0);
  });

  it('启动变换时清除当前未完成的移动手势', () => {
    const d = solidDoc(32, 32);
    const manager = new ToolManager();
    let live: LivePaint | null = null;
    const ctx = toolContext(d, {
      setLivePaint: (paint) => {
        live = paint;
      },
    });
    ctx.viewport.state.zoom = 1;
    manager.pointerDown(1, pointer(16, 16), ctx);
    manager.pointerMove(1, pointer(30, 16), ctx);
    expect(live).not.toBeNull();
    expect(manager.prepareTransform(ctx)).toBe(true);
    expect(live).toBeNull();
    expect(manager.beginTransform(ctx)).toBe(true);
    manager.cancelMode(ctx);
    expect(manager.pointerDown(2, pointer(16, 16), ctx)).toBe(true);
  });

  it('指针中断时结束拖动但保留变换预览', () => {
    const d = solidDoc(32, 32);
    const manager = new ToolManager();
    let live: LivePaint | null = null;
    const ctx = toolContext(d, {
      setLivePaint(paint) {
        live = paint;
      },
    });
    expect(manager.beginTransform(ctx)).toBe(true);
    const se = ctx.viewport.toScreen({ x: 32, y: 32 });
    const se2 = ctx.viewport.toScreen({ x: 40, y: 40 });
    expect(manager.pointerDown(1, pointer(32, 32, { screen: se }), ctx)).toBe(true);
    manager.pointerMove(1, pointer(40, 40, { screen: se2 }), ctx);
    expect(live).not.toBeNull();
    manager.pointerCancel(1, ctx);
    expect(manager.transforming).toBe(true);
    expect(live).not.toBeNull();
    expect(manager.keyDown({ code: 'Enter' } as KeyboardEvent, ctx)).toBe(true);
    expect(d.activeLayer?.surface.width).toBe(40);
  });

  it('Esc 取消不改图层，Enter 提交对角缩放', () => {
    const d = solidDoc(32, 32);
    const layer = d.activeLayer!;
    const compositor = new Compositor(d);
    compositor.composite();
    const manager = new ToolManager();
    let live: LivePaint | null = null;
    const ctx = toolContext(d, {
      setLivePaint(paint) {
        live = paint;
      },
    });
    expect(manager.beginTransform(ctx)).toBe(true);
    const se = ctx.viewport.toScreen({ x: 32, y: 32 });
    const se2 = ctx.viewport.toScreen({ x: 40, y: 40 });
    manager.pointerDown(1, pointer(32, 32, { screen: se }), ctx);
    manager.pointerMove(1, pointer(40, 40, { screen: se2 }), ctx);
    expect(live).not.toBeNull();
    expect(compositor.compositeLive(live!)!.surface.width).toBeGreaterThan(0);
    expect(layer.surface.width).toBe(32);
    manager.pointerUp(1, pointer(40, 40, { screen: se2 }), ctx);
    expect(manager.keyDown({ code: 'Escape' } as KeyboardEvent, ctx)).toBe(true);
    expect(manager.transforming).toBe(false);
    expect(layer.surface.width).toBe(32);

    expect(manager.beginTransform(ctx)).toBe(true);
    manager.pointerDown(1, pointer(32, 32, { screen: se }), ctx);
    manager.pointerUp(1, pointer(40, 40, { screen: se2 }), ctx);
    expect(manager.keyDown({ code: 'Enter' } as KeyboardEvent, ctx)).toBe(true);
    expect(layer.surface.width).toBe(40);
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
    d.undo();
    expect(layer.surface.width).toBe(32);
    compositor.dispose();
  });
});

describe('自由变换交互', () => {
  function start(width = 100, height = 50) {
    const doc = solidDoc(width, height);
    const ctx = toolContext(doc);
    ctx.viewport.setZoomPercent(100);
    const manager = new ToolManager();
    manager.beginTransform(ctx);
    const mode = manager.transformMode!;
    function drag(x: number, y: number, toX: number, toY: number, shift = false, alt = false) {
      const at = (x: number, y: number) =>
        pointer(x, y, { screen: ctx.viewport.toScreen({ x, y }), shift, alt });
      expect(manager.pointerDown(1, at(x, y), ctx)).toBe(true);
      manager.pointerUp(1, at(toX, toY), ctx);
    }
    return { doc, ctx, manager, mode, drag };
  }
  it('角点默认锁定当前比例，Shift 反转，边点单轴，Alt 保持中心', () => {
    const { mode, ctx, drag } = start();
    drag(100, 50, 150, 50);
    expect(mode.box).toMatchObject({ width: 140, height: 70 });
    drag(140, 70, 140, 100, true);
    expect(mode.box).toMatchObject({ width: 140, height: 100 });
    drag(140, 100, 210, 100);
    expect(mode.box.width / mode.box.height).toBeCloseTo(1.4);
    mode.edit('reset', ctx);
    drag(100, 25, 120, 25, false, true);
    expect(mode.box).toMatchObject({ cx: 50, cy: 25, width: 140, height: 50 });
    ctx.options.transformLinked = false;
    mode.edit('reset', ctx);
    drag(100, 50, 150, 50);
    expect(mode.box).toMatchObject({ width: 150, height: 50 });
    drag(150, 50, 180, 50, true);
    expect(mode.box.width / mode.box.height).toBeCloseTo(3);
  });
  it('Shift 移动约束到水平和对角，方向键整像素微移，撤销保留文字与原表面', () => {
    const { drag, mode, manager, doc, ctx } = start();
    const layer = doc.activeLayer!;
    layer.text = {
      content: 'A',
      fontFamily: 'sans-serif',
      fontSizePx: 20,
      color: RGBA_WHITE,
      align: 'left',
    };
    const surface = layer.surface;
    drag(50, 25, 61.6, 26, true);
    expect(mode.box).toMatchObject({ cx: 62, cy: 25 });
    drag(62, 25, 70, 31, true);
    expect(mode.box).toMatchObject({ cx: 69, cy: 32 });
    manager.keyDown({ code: 'ArrowLeft' } as KeyboardEvent, ctx);
    manager.keyDown({ code: 'ArrowUp', shiftKey: true } as KeyboardEvent, ctx);
    manager.commitMode(ctx);
    expect(layer).toMatchObject({ x: 18, y: -3, isText: true });
    expect(layer.surface).toBe(surface);
    doc.undo();
    expect(layer).toMatchObject({ x: 0, y: 0, isText: true });
  });
  it('输入宽度保留翻转，整圈旋转和重置都不产生空历史', () => {
    const { mode, manager, ctx, doc } = start();
    mode.edit('flipX', ctx);
    mode.edit({ field: 'width', value: 60 }, ctx);
    expect(mode.box).toMatchObject({ width: -60, height: 30 });
    mode.edit('flipY', ctx);
    expect(mode.box.height).toBe(-30);
    mode.edit('reset', ctx);
    mode.edit('left90', ctx);
    mode.edit('halfTurn', ctx);
    mode.edit('right90', ctx);
    mode.edit('halfTurn', ctx);
    expect(mode.box.rotation).toBe(0);
    manager.commitMode(ctx);
    expect(doc.history.undoCount).toBe(0);
  });
  it('微小图层中心可移动，外移的角点可缩放', () => {
    const { manager, ctx, drag, mode } = start(8, 8);
    expect(manager.cursor({ ...ctx, hover: { x: 4, y: 4 } })).toBe('move');
    drag(14, 14, 20, 20);
    expect(mode.box).toMatchObject({ width: 14, height: 14 });
  });
});
