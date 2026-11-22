// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LivePaint } from '../../src/document/ops/compositeLayers';
import { Compositor } from '../../src/canvas/Compositor';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { fillSurface, readPixels, writePixels } from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';
import { MoveTool } from '../../src/tools/move/MoveTool';
import { pointer, toolContext } from './toolContext';

describe('移动工具', () => {
  it('无选区时拖动图层偏移，松手一步撤销', () => {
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
    const ctx = toolContext(d);
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerMove(pointer(3, 4), ctx);
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
    tool.deactivate(ctx);
    tool.pointerUp(pointer(3, 4), ctx);
    expect(d.history.canUndo).toBe(false);
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerUp(pointer(3, 4), ctx);
    expect(layer.x).toBe(2);
    expect(layer.y).toBe(3);
    expect(d.history.undoLabel).toBe('移动');
    d.undo();
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
  });

  it('有选区时抬起像素并平移选区', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const layer = d.activeLayer!;
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([0, 255, 0, 255]), width: 1, height: 1 },
      1,
      1,
    );
    d.setSelection(Selection.fromRect(8, 8, { x: 1, y: 1, width: 1, height: 1 }));
    const tool = new MoveTool();
    const compositor = new Compositor(d);
    const source = { x: 1, y: 1, width: 1, height: 1 };
    const target = { ...source, x: 3, y: 2 };
    const green = [0, 255, 0, 255];
    let live: LivePaint | null = null;
    const ctx = toolContext(d, {
      setLivePaint(paint) {
        live = paint;
      },
    });
    tool.pointerDown(pointer(1, 1), ctx);
    tool.pointerMove(pointer(3, 2), ctx);
    expect([...readPixels(compositor.composite(), source).data]).toEqual(green);
    const preview = compositor.compositeLive(live!)!;
    expect([...readPixels(preview.surface, { ...source, x: 0, y: 0 }).data]).toEqual([0, 0, 0, 0]);
    expect([...readPixels(preview.surface, { ...target, x: 2, y: 1 }).data]).toEqual(green);
    tool.pointerUp(pointer(3, 2), ctx);
    expect(live).toBeNull();
    compositor.dispose();
    expect([
      ...readPixels(layer.surface, { x: 1, y: 1, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 0, 0, 0]);
    expect([
      ...readPixels(layer.surface, { x: 3, y: 2, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 255, 0, 255]);
    expect(d.selection?.bounds).toEqual({ x: 3, y: 2, width: 1, height: 1 });
    d.undo();
    expect([
      ...readPixels(layer.surface, { x: 1, y: 1, width: 1, height: 1 }).data.slice(0, 4),
    ]).toEqual([0, 255, 0, 255]);
  });

  it('方向键微移图层', () => {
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
    const ctx = toolContext(d);
    const ev = { code: 'ArrowRight', shiftKey: true } as KeyboardEvent;
    expect(tool.keyDown(ev, ctx)).toBe(true);
    expect(layer.x).toBe(10);
    fillSurface(layer.surface, RGBA_WHITE);
  });
});
