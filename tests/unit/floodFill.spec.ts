// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleFilterRequest } from '../../src/filters/dispatch';
import {
  FLOOD_FILL_WORKER_PIXELS,
  colorMatches,
  floodFillRegion,
  type FloodFillInput,
  shouldOffloadFloodFill,
} from '../../src/filters/floodFill';

function floodFillMask(input: FloodFillInput) {
  return floodFillRegion(input).mask;
}

function rgba(w: number, h: number, fill: [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return data;
}

function setPx(
  data: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  c: [number, number, number, number],
): void {
  const i = (y * w + x) * 4;
  data[i] = c[0];
  data[i + 1] = c[1];
  data[i + 2] = c[2];
  data[i + 3] = c[3];
}

describe('洪水填充', () => {
  it('容差按 RGBA 各通道最大差判断', () => {
    const data = new Uint8ClampedArray([100, 100, 100, 200, 132, 100, 100, 200]);
    expect(colorMatches(data, 1, 100, 100, 100, 200, 32)).toBe(true);
    expect(colorMatches(data, 1, 100, 100, 100, 200, 31)).toBe(false);
  });

  it('连续填充不越过不同颜色，不连续填充会选中不相邻的同色', () => {
    const w = 6;
    const h = 3;
    const data = rgba(w, h, [0, 0, 0, 255]);
    setPx(data, w, 1, 1, [255, 0, 0, 255]);
    setPx(data, w, 4, 1, [255, 0, 0, 255]);
    const contiguous = floodFillMask({
      data,
      width: w,
      height: h,
      x: 1,
      y: 1,
      tolerance: 0,
      contiguous: true,
    });
    expect(contiguous[1 * w + 1]).toBe(255);
    expect(contiguous[1 * w + 4]).toBe(0);
    expect(contiguous[0]).toBe(0);

    const global = floodFillMask({
      data,
      width: w,
      height: h,
      x: 1,
      y: 1,
      tolerance: 0,
      contiguous: false,
    });
    expect(global[1 * w + 1]).toBe(255);
    expect(global[1 * w + 4]).toBe(255);
    expect(global[0]).toBe(0);
  });

  it('扫描线能填满连通区域，对角不相邻', () => {
    const w = 4;
    const h = 4;
    const data = rgba(w, h, [10, 20, 30, 255]);
    setPx(data, w, 2, 0, [1, 2, 3, 255]);
    const mask = floodFillMask({
      data,
      width: w,
      height: h,
      x: 0,
      y: 3,
      tolerance: 0,
      contiguous: true,
    });
    expect([...mask].filter((v) => v === 255)).toHaveLength(15);
    expect(mask[2]).toBe(0);
  });

  it('8000×6000 走 Worker 阈值', () => {
    expect(shouldOffloadFloodFill(8000 * 6000)).toBe(true);
    expect(shouldOffloadFloodFill(FLOOD_FILL_WORKER_PIXELS)).toBe(false);
    expect(shouldOffloadFloodFill(FLOOD_FILL_WORKER_PIXELS + 1)).toBe(true);
  });

  it('Worker 协议与纯函数结果一致', () => {
    const data = rgba(2, 2, [8, 8, 8, 255]);
    setPx(data, 2, 1, 1, [200, 0, 0, 255]);
    const expected = floodFillMask({
      data,
      width: 2,
      height: 2,
      x: 0,
      y: 0,
      tolerance: 0,
      contiguous: true,
    });
    const response = handleFilterRequest({
      type: 'floodFill',
      jobId: 7,
      width: 2,
      height: 2,
      pixels: data.buffer.slice(0) as ArrayBuffer,
      x: 0,
      y: 0,
      tolerance: 0,
      contiguous: true,
    });
    expect(response.type).toBe('done');
    if (response.type !== 'done' || !response.mask) throw new Error('expected mask');
    expect(response.jobId).toBe(7);
    expect([...new Uint8Array(response.mask)]).toEqual([...expected]);
  });
});

it('完全透明的像素忽略隐藏 RGB', () => {
  expect(colorMatches(Uint8Array.of(200, 30, 0, 0), 0, 0, 0, 0, 0, 0)).toBe(true);
});
it('边缘仅过渡一圈，扩展按像素推进，Worker 保留选区权重', () => {
  const data = rgba(5, 1, [64, 0, 0, 255]);
  setPx(data, 5, 0, 0, [0, 0, 0, 255]);
  const input = { width: 5, height: 1, x: 0, y: 0, tolerance: 32, contiguous: true };
  expect([...floodFillMask({ ...input, data })]).toEqual([255, 0, 0, 0, 0]);
  expect([...floodFillMask({ ...input, data, antiAlias: true })]).toEqual([255, 128, 0, 0, 0]);
  const result = handleFilterRequest({
    ...input,
    type: 'floodFill',
    jobId: 1,
    pixels: data.buffer as ArrayBuffer,
    antiAlias: true,
    expand: 1,
    selection: Uint8Array.of(255, 255, 128, 255, 255),
  });
  if (result.type !== 'done' || !result.mask) throw new Error('missing mask');
  expect([...new Uint8Array(result.mask)]).toEqual([255, 255, 64, 0, 0]);
  expect(result.bounds).toEqual({ x: 0, y: 0, width: 3, height: 1 });
});
it('消除锯齿平滑斜线台阶，不侵入直边', () => {
  const data = rgba(3, 2, [0, 0, 0, 255]);
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [0, 1],
  ] as const)
    setPx(data, 3, x, y, [255, 255, 255, 255]);
  expect([
    ...floodFillMask({
      data,
      width: 3,
      height: 2,
      x: 0,
      y: 0,
      tolerance: 0,
      contiguous: true,
      antiAlias: true,
    }),
  ]).toEqual([255, 255, 0, 255, 32, 0]);
});
