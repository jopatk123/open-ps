// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LivePaint } from '../../src/document/ops/compositeLayers';
import { Compositor } from '../../src/canvas/Compositor';
import { createDocument } from '../../src/document/createDocument';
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
