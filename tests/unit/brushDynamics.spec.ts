// @vitest-environment node
import { it, expect, vi } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { readPixels } from '../../src/document/surface';
import { BrushTool } from '../../src/tools/brush/BrushTool';
import { pointer, toolContext } from './toolContext';
import { pixelCoverage } from '../../src/tools/brush/dab';
import type { LivePaint } from '../../src/document/ops/compositeLayers';
import { Compositor } from '../../src/canvas/Compositor';

function setup() {
  const doc = createDocument({
    name: 'test',
    width: 320,
    height: 32,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const tool = new BrushTool();
  let live: LivePaint | null = null;
  const ctx = toolContext(doc, {
    setLivePaint(p) {
      live = p;
    },
  });
  const alpha = (x: number, y = 10) =>
    readPixels(doc.activeLayer!.surface, { x, y, width: 1, height: 1 }).data[3]!;
  const click = (x: number, extra: Parameters<typeof pointer>[2] = {}) => {
    const p = pointer(x, 10.5, extra);
    tool.pointerDown(p, ctx);
    tool.pointerUp(p, ctx);
  };
  return { doc, tool, ctx, alpha, click, b: ctx.options.brush, preview: () => live };
}
it('Shift 接续上一次落点，撤销只移除新线段', () => {
  const { doc, click, alpha } = setup();
  click(1);
  click(270, { shift: true });
  expect(alpha(150)).toBe(255);
  doc.undo();
  expect(alpha(150)).toBe(0);
  expect(alpha(1)).toBe(255);
});
it('低流量随距离累积，合并事件与逐次采样等价，受不透明度限制', () => {
  function paint(many: boolean) {
    const { tool, ctx, alpha, b } = setup();
    Object.assign(b, { flow: 10, size: 12, opacity: 50, smoothing: 0 });
    tool.pointerDown(pointer(10, 10), ctx);
    if (many) for (let i = 11; i < 61; i++) tool.pointerMove(pointer(i, 10), ctx);
    tool.pointerUp(pointer(61, 10), ctx);
    return alpha(30);
  }
  expect(paint(true)).toBe(paint(false));
  expect(paint(true)).toBeGreaterThan(13);
  expect(paint(true)).toBeLessThan(128);
});
it('压感只影响数位笔，松开时压力归零保留末端', () => {
  const { b, alpha, click } = setup();
  b.pressureFlow = true;
  click(5, { pen: true, pressure: 0.25 });
  click(7, { pressure: 0.25 });
  expect(alpha(5)).toBe(64);
  expect(alpha(7)).toBe(255);
});
it('喷枪按住持续累积，松开清理定时器', () => {
  vi.useFakeTimers();
  try {
    const { tool, ctx, b, alpha } = setup();
    b.airbrush = true;
    b.flow = 20;
    tool.pointerDown(pointer(1, 10), ctx);
    vi.advanceTimersByTime(150);
    tool.pointerUp(pointer(1, 10), ctx);
    expect(alpha(1)).toBe(151);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it('移动不足一次间距也预览真实末端，跨块预览与提交一致', () => {
  const { doc, tool, ctx, b, alpha, preview } = setup();
  Object.assign(b, { size: 100, flow: 40, smoothing: 80 });
  tool.pointerDown(pointer(80, 10), ctx);
  tool.pointerMove(pointer(85, 10), ctx);
  const compositor = new Compositor(doc);
  const patches = compositor.previewTiles(preview()!.tiles!, {
    x: 0,
    y: 0,
    width: 320,
    height: 32,
  });
  const patch = patches.find((p) => p.rect.x === 128)!;
  const value = readPixels(patch.surface, {
    x: 134 - patch.rect.x,
    y: 10 - patch.rect.y,
    width: 1,
    height: 1,
  }).data[3];
  tool.pointerUp(pointer(85, 10), ctx);
  expect(value).toBeGreaterThan(0);
  expect(value).toBe(alpha(134));
  compositor.dispose();
});
it('小软笔移动半像素时总覆盖量稳定，硬笔边缘有过渡', () => {
  function sum(offset: number) {
    let n = 0;
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) n += pixelCoverage(x + offset, y + offset, 1, 0);
    return n;
  }
  expect(sum(0.5)).toBeCloseTo(sum(0), 2);
  expect(pixelCoverage(1, 0, 1, 1)).toBeGreaterThan(0);
});

it('方形图片笔尖旋转后保留跨块的角', () => {
  const { b, alpha, click } = setup();
  b.size = 20;
  b.angle = 45;
  b.tip = new Uint8Array(128 * 128).fill(255);
  click(116.5);
  expect(alpha(129)).toBe(255);
  expect(alpha(131)).toBe(0);
});
it('极低流量的亚灰阶盖印可以累积', () => {
  const { b, alpha, tool, ctx } = setup();
  b.flow = 1;
  b.pressureFlow = true;
  tool.pointerDown(pointer(10.1, 10, { pen: true, pressure: 0.15 }), ctx);
  tool.pointerUp(pointer(10.6, 10, { pen: true, pressure: 0 }), ctx);
  expect(alpha(10)).toBe(1);
});
it('正片叠底在预览、写入和撤销中一致', () => {
  const { doc, b, tool, ctx, click, preview } = setup();
  click(10);
  b.mode = 'multiply';
  ctx.foreground = { r: 0, g: 255, b: 0, a: 255 };
  tool.pointerDown(pointer(10, 10), ctx);
  const compositor = new Compositor(doc);
  const patch = compositor.previewTiles(preview()!.tiles!, {
    x: 0,
    y: 0,
    width: 320,
    height: 32,
  })[0]!;
  const black = [0, 0, 0, 255];
  expect([...readPixels(patch.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual(black);
  tool.pointerUp(pointer(10, 10), ctx);
  const pixel = () => [
    ...readPixels(doc.activeLayer!.surface, { x: 10, y: 10, width: 1, height: 1 }).data,
  ];
  expect(pixel()).toEqual(black);
  doc.undo();
  expect(pixel()).toEqual([255, 0, 0, 255]);
  compositor.dispose();
});
