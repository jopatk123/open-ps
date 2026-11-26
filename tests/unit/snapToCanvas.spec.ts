// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { snapOffsetToCanvas, snapThreshold } from '../../src/tools/move/snapToCanvas';

describe('snapOffsetToCanvas', () => {
  const canvas = { width: 32, height: 24 };
  const layer = { x: 10, y: 8, width: 6, height: 4 };

  it('没有内容边界时不吸附', () => {
    expect(snapOffsetToCanvas(null, { x: -7, y: -6 }, canvas, 8)).toEqual({
      offset: { x: -7, y: -6 },
      edges: [],
    });
  });

  it('远离边缘时不吸附', () => {
    expect(snapOffsetToCanvas(layer, { x: 4, y: 3 }, canvas, 8)).toEqual({
      offset: { x: 4, y: 3 },
      edges: [],
    });
  });

  it('左/上边缘靠近画布原点时吸附并报告参考边', () => {
    expect(snapOffsetToCanvas(layer, { x: -7, y: -6 }, canvas, 8)).toEqual({
      offset: { x: -10, y: -8 },
      edges: ['left', 'top'],
    });
  });

  it('右/下边缘靠近画布对应边时吸附', () => {
    expect(snapOffsetToCanvas(layer, { x: 15, y: 11 }, canvas, 8)).toEqual({
      offset: { x: 16, y: 12 },
      edges: ['right', 'bottom'],
    });
  });

  it('同时靠近两边时取更近的一边', () => {
    const tall = { x: 0, y: 0, width: 30, height: 4 };
    expect(snapOffsetToCanvas(tall, { x: 1, y: 0 }, canvas, 8)).toEqual({
      offset: { x: 2, y: 0 },
      edges: ['right', 'top'],
    });
  });

  it('贴齐画布时左右参考线可同时出现', () => {
    const full = { x: 0, y: 10, width: 32, height: 4 };
    expect(snapOffsetToCanvas(full, { x: 0, y: 0 }, canvas, 8)).toEqual({
      offset: { x: 0, y: 0 },
      edges: ['left', 'right'],
    });
  });

  it('阈值随缩放换算为文档像素', () => {
    expect(snapThreshold(1)).toBe(8);
    expect(snapThreshold(2)).toBe(4);
  });
});
