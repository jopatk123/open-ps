// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { fillSurface, readPixels, writePixels } from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';
import { CloneTool } from '../../src/tools/clone/CloneTool';
import type { ToolContext } from '../../src/tools/Tool';
import { pointer, toolContext } from './toolContext';

const RED = [255, 0, 0, 255] as const;

function px(d: ReturnType<typeof createDocument>, x: number, y: number) {
  return [...readPixels(d.activeLayer!.surface, { x, y, width: 1, height: 1 }).data];
}

function doc() {
  const d = createDocument({
    name: 't',
    width: 8,
    height: 8,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
  writePixels(
    d.activeLayer!.surface,
    { data: new Uint8ClampedArray(RED), width: 1, height: 1 },
    0,
    0,
  );
  return d;
}

function sampleThenPaint(
  tool: CloneTool,
  ctx: ToolContext,
  source: { x: number; y: number },
  dest: { x: number; y: number },
  extra?: { moveTo?: { x: number; y: number } },
) {
  tool.pointerDown(pointer(source.x, source.y, { alt: true }), ctx);
  tool.pointerDown(pointer(dest.x, dest.y), ctx);
  if (extra?.moveTo) tool.pointerMove(pointer(extra.moveTo.x, extra.moveTo.y), ctx);
  tool.pointerUp(pointer(extra?.moveTo?.x ?? dest.x, extra?.moveTo?.y ?? dest.y), ctx);
}

describe('仿制工具', () => {
  it('未设定取样点时涂抹不改像素', () => {
    const d = doc();
    const tool = new CloneTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(3.01, 0.01), ctx);
    tool.pointerUp(pointer(3.01, 0.01), ctx);
    expect(px(d, 3, 0)).toEqual([255, 255, 255, 255]);
    expect(d.history.canUndo).toBe(false);
  });

  it('Alt+点击取样后把源像素复制到落点，一步撤销', () => {
    const d = doc();
    const tool = new CloneTool();
    const ctx = toolContext(d);
    sampleThenPaint(tool, ctx, { x: 0.01, y: 0.01 }, { x: 3.01, y: 0.01 });
    expect(px(d, 3, 0)).toEqual([...RED]);
    expect(d.history.undoLabel).toBe('仿制');
    d.undo();
    expect(px(d, 3, 0)).toEqual([255, 255, 255, 255]);
  });

  it('同一笔使用按下时的图层快照，避免把刚盖上的像素再取样', () => {
    const d = doc();
    const tool = new CloneTool();
    const ctx = toolContext(d);
    sampleThenPaint(
      tool,
      ctx,
      { x: 0.01, y: 0.01 },
      { x: 1.01, y: 0.01 },
      { moveTo: { x: 3.01, y: 0.01 } },
    );
    expect(px(d, 1, 0)).toEqual([...RED]);
    expect(px(d, 2, 0)).toEqual([255, 255, 255, 255]);
    expect(px(d, 3, 0)).toEqual([255, 255, 255, 255]);
    expect(px(d, 0, 0)).toEqual([...RED]);
  });

  it('取样点与落点的小数部分不同也会复制正确的像素', () => {
    const d = doc();
    sampleThenPaint(new CloneTool(), toolContext(d), { x: 0.1, y: 0.1 }, { x: 3.9, y: 4.9 });
    expect(px(d, 3, 4)).toEqual([...RED]);
  });

  it('每个文档独立保留取样点和对齐偏移', () => {
    const first = doc();
    const second = doc();
    const tool = new CloneTool();
    const firstCtx = toolContext(first);
    const secondCtx = toolContext(second);
    sampleThenPaint(tool, firstCtx, { x: 0.5, y: 0.5 }, { x: 3.5, y: 0.5 });

    tool.pointerDown(pointer(3.5, 0.5), secondCtx);
    tool.pointerUp(pointer(3.5, 0.5), secondCtx);
    expect(second.history.canUndo).toBe(false);
    sampleThenPaint(tool, secondCtx, { x: 0.5, y: 0.5 }, { x: 5.5, y: 0.5 });
    expect(px(second, 5, 0)).toEqual([...RED]);

    tool.pointerDown(pointer(2.5, 0.5), firstCtx);
    tool.pointerUp(pointer(2.5, 0.5), firstCtx);
    expect(px(first, 2, 0)).toEqual([0, 0, 0, 0]);
  });

  it('指针中断时提交已盖印的像素并记住对齐偏移', () => {
    const d = doc();
    const tool = new CloneTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(0.5, 0.5, { alt: true }), ctx);
    tool.pointerDown(pointer(3.5, 0.5), ctx);
    tool.pointerCancel(ctx);
    expect(px(d, 3, 0)).toEqual([...RED]);
    expect(d.history.undoLabel).toBe('仿制');
    tool.pointerDown(pointer(4.5, 0.5), ctx);
    tool.pointerUp(pointer(4.5, 0.5), ctx);
    expect(px(d, 4, 0)).toEqual([255, 255, 255, 255]);
  });

  it('取消第一笔后，下一笔仍从取样点开始对齐', () => {
    const d = doc();
    const tool = new CloneTool();
    const ctx = toolContext(d);
    tool.pointerDown(pointer(0.5, 0.5, { alt: true }), ctx);
    tool.pointerDown(pointer(3.5, 0.5), ctx);
    tool.deactivate(ctx);
    expect(d.history.canUndo).toBe(false);

    tool.pointerDown(pointer(4.5, 0.5), ctx);
    tool.pointerUp(pointer(4.5, 0.5), ctx);
    expect(px(d, 4, 0)).toEqual([...RED]);
  });

  it('半透明地仿制透明像素时保留目标颜色，只降低 alpha', () => {
    const d = doc();
    const ctx = toolContext(d);
    ctx.options.clone.opacity = 50;
    sampleThenPaint(new CloneTool(), ctx, { x: -1, y: 0.5 }, { x: 0.5, y: 0.5 });
    expect(px(d, 0, 0)).toEqual([255, 0, 0, 128]);
  });

  it('对齐时跨笔触保持偏移；非对齐时每笔都从取样点重新开始', () => {
    const alignedDoc = doc();
    const aligned = new CloneTool();
    const alignedCtx = toolContext(alignedDoc);
    sampleThenPaint(aligned, alignedCtx, { x: 0.5, y: 0.5 }, { x: 3.5, y: 0.5 });
    aligned.pointerDown(pointer(4.5, 0.5), alignedCtx);
    aligned.pointerUp(pointer(4.5, 0.5), alignedCtx);
    expect(px(alignedDoc, 3, 0)).toEqual([...RED]);
    expect(px(alignedDoc, 4, 0)).toEqual([255, 255, 255, 255]);

    const resetDoc = doc();
    const reset = new CloneTool();
    const resetCtx = toolContext(resetDoc, {
      options: {
        ...toolContext(resetDoc).options,
        clone: { size: 1, hardness: 100, opacity: 100, aligned: false },
      },
    });
    sampleThenPaint(reset, resetCtx, { x: 0.5, y: 0.5 }, { x: 3.5, y: 0.5 });
    reset.pointerDown(pointer(4.5, 0.5), resetCtx);
    reset.pointerUp(pointer(4.5, 0.5), resetCtx);
    expect(px(resetDoc, 4, 0)).toEqual([...RED]);
  });

  it('选区外不盖印；源在图层外时硬笔擦成透明', () => {
    const clipped = doc();
    clipped.setSelection(Selection.fromRect(8, 8, { x: 0, y: 0, width: 2, height: 2 }));
    const clipTool = new CloneTool();
    sampleThenPaint(clipTool, toolContext(clipped), { x: 0.01, y: 0.01 }, { x: 5.01, y: 5.01 });
    expect(px(clipped, 5, 5)).toEqual([255, 255, 255, 255]);
    expect(clipped.history.canUndo).toBe(false);

    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    fillSurface(d.activeLayer!.surface, RGBA_WHITE);
    const tool = new CloneTool();
    const ctx = toolContext(d);
    sampleThenPaint(tool, ctx, { x: -4, y: 0.01 }, { x: 1.01, y: 1.01 });
    expect(px(d, 1, 1)[3]).toBe(0);
  });

  it('文字图层在确认栅格化后才提交仿制', () => {
    const d = doc();
    const layer = d.activeLayer!;
    layer.text = {
      content: 'A',
      fontFamily: 'sans-serif',
      fontSizePx: 16,
      color: { r: 0, g: 0, b: 0, a: 255 },
      align: 'left',
    };
    const then = vi.fn();
    const ensureRasterized = vi.fn((run: () => void) => {
      then.mockImplementation(run);
      return false;
    });
    const tool = new CloneTool();
    const ctx = toolContext(d, { ensureRasterized });
    sampleThenPaint(tool, ctx, { x: 0.01, y: 0.01 }, { x: 3.01, y: 0.01 });
    expect(ensureRasterized).toHaveBeenCalledOnce();
    expect(px(d, 3, 0)).toEqual([255, 255, 255, 255]);
    then();
    expect(px(d, 3, 0)).toEqual([...RED]);
  });
});
