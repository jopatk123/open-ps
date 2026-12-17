import { defaultBrush } from '../../src/tools/brush/options';
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createViewState, Viewport } from '../../src/canvas/Viewport';
import { createDocument } from '../../src/document/createDocument';
import type { Document } from '../../src/document/Document';
import { commitSelection } from '../../src/app/selectionActions';
import { S } from '../../src/app/strings';
import { RGBA_WHITE } from '../../src/lib/color';
import { MarqueeTool } from '../../src/tools/marquee/MarqueeTool';
import {
  defaultTextToolOptions,
  type ToolContext,
  type ToolPointerEvent,
} from '../../src/tools/Tool';

function doc(): Document {
  return createDocument({
    name: 't',
    width: 20,
    height: 20,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}

function ctxOf(d: Document, space = false): ToolContext {
  const viewport = new Viewport(createViewState(1), d.width, d.height);
  viewport.setHostSize(20, 20, 1);
  return {
    doc: d,
    viewport,
    options: {
      move: { autoSelect: false, snap: true },
      marquee: {
        mode: 'new',
        shape: 'rect',
        feather: 0,
        style: 'normal',
        ratio: { x: 1, y: 1 },
        size: { x: 100, y: 100 },
      },
      pen: { mode: 'new', feather: 0, antiAlias: true, preview: true },
      lasso: { mode: 'new', polygon: false, feather: 0 },
      magicWand: {
        mode: 'new',
        tolerance: 32,
        contiguous: true,
        antiAlias: true,
        expand: 0,
        allLayers: false,
      },
      brush: { ...defaultBrush(), size: 20, hardness: 100, opacity: 100, maskMode: 'hide' },
      eyedropper: { sampleSize: 'point', sample: 'all' },
      clone: { size: 20, hardness: 100, opacity: 100, aligned: true },
      fill: {
        tolerance: 32,
        contiguous: true,
        antiAlias: true,
        expand: 0,
        allLayers: false,
        opacity: 100,
      },
      text: defaultTextToolOptions('sans-serif', { fontSize: 16 }),
    },
    foreground: { r: 0, g: 0, b: 0, a: 255 },
    spaceDown: space,
    altDown: false,
    hover: null,
    requestRender() {},
    requestOverlay() {},
    panBy() {},
    commitSelection(next, kind) {
      const label =
        kind === 'deselect'
          ? S.history.deselect
          : kind === 'move'
            ? S.history.moveSelection
            : S.history.select;
      commitSelection(d, next, label);
    },
    execute(cmd) {
      d.execute(cmd);
    },
    setForeground() {},
    setLivePaint() {},
    sampleColor() {
      return null;
    },
    adjustBrush() {},
    composite() {
      throw new Error('未提供合成画面');
    },
    reportFloodFillError() {},
    reportLayerSurfaceTooLarge() {},
    historyLabel(kind) {
      return S.history[kind];
    },
    setToolSession() {},
    setTextEditor() {},
    loadTextStyle() {},
    textLayerName() {
      return '文字';
    },
    ensureRasterized() {
      return true;
    },
    selectLayer() {},
  };
}

function ev(x: number, y: number, extra: Partial<ToolPointerEvent> = {}): ToolPointerEvent {
  return {
    doc: { x, y },
    screen: { x, y },
    pressure: 0.5,
    buttons: 1,
    shift: false,
    alt: false,
    ctrl: false,
    coalesced: [],
    ...extra,
  };
}

describe('选择工具', () => {
  it('拖出矩形选区，点击空白取消', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    tool.pointerDown(ev(2, 2), ctx);
    tool.pointerMove(ev(8, 6), ctx);
    tool.pointerUp(ev(8, 6), ctx);
    expect(d.selection?.bounds).toEqual({ x: 2, y: 2, width: 6, height: 4 });
    tool.pointerDown(ev(0, 0), ctx);
    tool.pointerUp(ev(0, 0), ctx);
    expect(d.selection).toBeNull();
    d.undo();
    expect(d.selection?.bounds.width).toBe(6);
  });

  it('Shift 添加、Alt 减去', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    tool.pointerDown(ev(0, 0), ctx);
    tool.pointerMove(ev(4, 4), ctx);
    tool.pointerUp(ev(4, 4), ctx);
    tool.pointerDown(ev(2, 0, { shift: true }), ctx);
    tool.pointerMove(ev(8, 4, { shift: true }), ctx);
    tool.pointerUp(ev(8, 4, { shift: true }), ctx);
    expect(d.selection?.contains(0, 0)).toBe(true);
    expect(d.selection?.contains(7, 3)).toBe(true);
    tool.pointerDown(ev(0, 0, { alt: true }), ctx);
    tool.pointerMove(ev(3, 3, { alt: true }), ctx);
    tool.pointerUp(ev(3, 3, { alt: true }), ctx);
    expect(d.selection?.contains(0, 0)).toBe(false);
    expect(d.selection?.contains(7, 3)).toBe(true);
  });

  it('在选区内部拖动平移轮廓', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    tool.pointerDown(ev(1, 1), ctx);
    tool.pointerMove(ev(5, 5), ctx);
    tool.pointerUp(ev(5, 5), ctx);
    tool.pointerDown(ev(2, 2), ctx);
    tool.pointerMove(ev(4, 3), ctx);
    tool.pointerUp(ev(4, 3), ctx);
    expect(d.selection?.bounds).toEqual({ x: 3, y: 2, width: 4, height: 4 });
  });

  it('椭圆选框中心选中、角点未选中；羽化扩展包围盒', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    ctx.options.marquee.shape = 'ellipse';
    tool.pointerDown(ev(2, 2), ctx);
    tool.pointerMove(ev(18, 18), ctx);
    tool.pointerUp(ev(18, 18), ctx);
    expect(d.selection?.contains(10, 10)).toBe(true);
    expect(d.selection?.contains(2, 2)).toBe(false);
    ctx.options.marquee.shape = 'rect';
    ctx.options.marquee.feather = 3;
    tool.pointerDown(ev(6, 6), ctx);
    tool.pointerMove(ev(10, 10), ctx);
    tool.pointerUp(ev(10, 10), ctx);
    expect(d.selection).not.toBeNull();
    expect(d.selection!.bounds.width).toBeGreaterThan(4);
    expect(d.selection!.isRectangular).toBe(false);
  });

  it('指针中断时提交当前选框，Escape 仍放弃', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    tool.pointerDown(ev(2, 2), ctx);
    tool.pointerMove(ev(8, 6), ctx);
    tool.pointerCancel(ctx);
    expect(d.selection?.bounds).toEqual({ x: 2, y: 2, width: 6, height: 4 });
    expect(d.history.undoCount).toBe(1);
    expect(tool.busy()).toBe(false);
    tool.pointerDown(ev(1, 1), ctx);
    tool.pointerMove(ev(12, 12), ctx);
    expect(tool.keyDown({ code: 'Escape' } as KeyboardEvent, ctx)).toBe(true);
    expect(d.selection?.bounds).toEqual({ x: 2, y: 2, width: 6, height: 4 });
    expect(tool.busy()).toBe(false);
  });

  it('椭圆选框指针中断时同样提交当前形状', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    ctx.options.marquee.shape = 'ellipse';
    tool.pointerDown(ev(2, 2), ctx);
    tool.pointerMove(ev(18, 18), ctx);
    tool.pointerCancel(ctx);
    expect(d.selection?.contains(10, 10)).toBe(true);
    expect(d.selection?.contains(2, 2)).toBe(false);
    expect(tool.busy()).toBe(false);
  });

  it('移动选区时指针中断保留原位置', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    tool.pointerDown(ev(1, 1), ctx);
    tool.pointerMove(ev(5, 5), ctx);
    tool.pointerUp(ev(5, 5), ctx);
    tool.pointerDown(ev(2, 2), ctx);
    tool.pointerMove(ev(4, 3), ctx);
    tool.pointerCancel(ctx);
    expect(d.selection?.bounds).toEqual({ x: 1, y: 1, width: 4, height: 4 });
  });

  it('以松手位置提交，拖动中按 Shift 约束选框为正方形', () => {
    const d = doc();
    const tool = new MarqueeTool();
    const ctx = ctxOf(d);
    ctx.options.marquee.mode = 'add';
    tool.pointerDown(ev(1, 1), ctx);
    tool.pointerMove(ev(3, 2, { shift: true }), ctx);
    tool.pointerUp(ev(5, 2, { shift: true }), ctx);
    expect(d.selection?.bounds).toEqual({ x: 1, y: 1, width: 4, height: 4 });
  });
});

it('固定尺寸点击按整数定位，固定比例支持反向拖出', () => {
  const ctx = ctxOf(doc()),
    tool = new MarqueeTool();
  const m = ctx.options.marquee;
  m.style = 'fixed';
  m.size = { x: 7, y: 3 };
  tool.pointerDown(ev(1.5, 2.7), ctx);
  tool.pointerUp(ev(1.5, 2.7), ctx);
  expect(ctx.doc.selection?.bounds).toEqual({ x: 1, y: 2, width: 7, height: 3 });
  m.style = 'ratio';
  m.ratio = { x: 2, y: 1 };
  tool.pointerDown(ev(18, 18), ctx);
  tool.pointerUp(ev(10, 17), ctx);
  expect(ctx.doc.selection?.bounds).toEqual({ x: 10, y: 14, width: 8, height: 4 });
});
it('移动椭圆复用轮廓，中断不提交，方向键只移动选区', () => {
  const ctx = ctxOf(doc()),
    tool = new MarqueeTool();
  ctx.options.marquee.shape = 'ellipse';
  tool.pointerDown(ev(1, 1), ctx);
  tool.pointerUp(ev(7, 7), ctx);
  const before = ctx.doc.selection;
  tool.pointerDown(ev(4, 4), ctx);
  tool.pointerMove(ev(8, 5, { shift: true }), ctx);
  expect(tool.selectionPreview()).toEqual({ selection: before, offset: { x: 4, y: 0 } });
  tool.pointerCancel(ctx);
  expect(ctx.doc.selection).toBe(before);
  expect(ctx.doc.history.undoCount).toBe(1);
  tool.keyDown({ code: 'ArrowRight', shiftKey: true } as KeyboardEvent, ctx);
  expect(ctx.doc.selection?.bounds.x).toBe(11);
});
