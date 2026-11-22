import { describe, expect, it } from 'vitest';
import { blendEdges, encodeColor, linearChannel } from '../../src/caf/blend';
import { contentAwareFill } from '../../src/caf/fill';
import { makeLevel, reduce } from '../../src/caf/pyramid';
import { scene } from '../fixtures/caf/scenes';

function difference(actual: Uint8ClampedArray, expected: Uint8ClampedArray, pixel: number): number {
  const offset = pixel * 4;
  let error = 0;
  for (let c = 0; c < 4; c++) error += Math.abs(actual[offset + c]! - expected[offset + c]!);
  return error / 4;
}

describe('智能填充', () => {
  it('消除渐变上的物体，保留选区外像素，并报告单调进度', () => {
    const fixture = scene(
      96,
      72,
      (x, y) => [55 + x + y / 3, 72 + x / 2, 60 + y, 255],
      (x, y) => (x - 47) ** 2 + (y - 34) ** 2 < 15 ** 2,
    );
    const progress: number[] = [];
    const output = contentAwareFill(fixture, (value) => progress.push(value))!;
    let count = 0;
    let sum = 0;
    let edge = 0;
    for (let i = 0; i < fixture.mask.length; i++) {
      const diff = difference(output, fixture.expected, i);
      if (!fixture.mask[i]) {
        expect(diff).toBe(0);
        continue;
      }
      count++;
      sum += diff;
      if (
        !fixture.mask[i - 1] ||
        !fixture.mask[i + 1] ||
        !fixture.mask[i - 96] ||
        !fixture.mask[i + 96]
      ) {
        edge = Math.max(edge, diff);
      }
    }
    expect(sum / count).toBeLessThan(12);
    expect(edge).toBeLessThan(8);
    expect(progress.length).toBeGreaterThan(4);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
    expect(contentAwareFill(fixture)).toEqual(output);
  });

  it('延续穿过选区的高对比线条和重复纹理', () => {
    const fixture = scene(
      96,
      72,
      (x, y) => {
        const line = Math.abs(y - Math.floor(x / 2) - 12) <= 1;
        const texture = x % 6 < 3 === y % 6 < 3 ? 16 : 0;
        const value = line ? 55 : 175 + texture;
        return [value, value, value, 255];
      },
      (x, y) => x >= 43 && x <= 52 && y >= 30 && y <= 41,
    );
    const output = contentAwareFill(fixture)!;
    let lineError = 0;
    let lineCount = 0;
    for (let p = 0; p < fixture.mask.length; p++) {
      if (fixture.mask[p] && fixture.expected[p * 4] === 55) {
        lineError += difference(output, fixture.expected, p);
        lineCount++;
      }
    }
    expect(lineError / lineCount).toBeLessThan(36);
    expect(difference(output, fixture.expected, 31 * 96 + 49)).toBeLessThan(25);
  });

  it('保留半透明内容和透明背景，避免隐藏 RGB 渗入边缘', () => {
    const fixture = scene(
      56,
      44,
      (_x, y) => (y < 12 ? [0, 255, 0, 0] : [210, 80, 26, 95]),
      (x, y) => x >= 19 && x <= 29 && y >= 16 && y <= 26,
    );
    const output = contentAwareFill(fixture)!;
    expect(difference(output, fixture.expected, 21 * 56 + 24)).toBeLessThan(4);
    expect(output.slice(0, 4)).toEqual(fixture.pixels.slice(0, 4));
    const clear = scene(
      28,
      30,
      () => [255, 0, 0, 0],
      (x, y) => x >= 10 && x <= 14 && y >= 9 && y <= 16,
    );
    expect(contentAwareFill(clear)?.slice((12 * 28 + 12) * 4, (12 * 28 + 13) * 4)).toEqual(
      new Uint8ClampedArray([0, 0, 0, 0]),
    );
  });

  it('处理贴边的窄选区，并拒绝没有取样来源的全选', () => {
    const fixture = scene(
      1,
      12,
      () => [30, 80, 110, 255],
      (_x, y) => y <= 3,
    );
    expect(contentAwareFill(fixture)).toEqual(fixture.expected);
    fixture.mask.fill(1);
    expect(contentAwareFill(fixture)).toBeNull();
  });

  it('降采样后若整层变洞，则保留含原图像素的格子，而不是误判无来源', () => {
    const fixture = scene(
      8,
      8,
      () => [40, 90, 130, 255],
      (_x, y) => y < 7,
    );
    expect([...reduce(fixture, 2).mask].every(Boolean)).toBe(true);
    expect([...reduce(fixture, 2, 'all').mask].some((value) => !value)).toBe(true);
    const output = contentAwareFill(fixture, () => {}, 16);
    expect(output).not.toBeNull();
    expect(output!.slice(7 * 8 * 4, 8 * 8 * 4)).toEqual(fixture.expected.slice(7 * 8 * 4));
    expect(output!.slice(3 * 8 * 4, 3 * 8 * 4 + 4)).not.toEqual(
      new Uint8ClampedArray([248, 7, 177, 255]),
    );
  });

  it('受限分辨率计算后仍保留原尺寸的高频纹理和选区外像素', () => {
    const fixture = scene(
      1025,
      513,
      (x, y) => [x % 2 ? 63 : 125, y % 2 ? 140 : 90, 210, 255],
      (x, y) => x >= 500 && x < 551 && y >= 220 && y < 290,
    );
    const output = contentAwareFill(fixture)!;
    expect(output.length).toBe(fixture.expected.length);
    expect(output.every((value, i) => value === fixture.expected[i])).toBe(true);
  });
});

it('泊松校正从可见原图取边界，消除色差且保持合成纹理的局部变化', () => {
  const width = 60;
  const fixture = scene(
    width,
    40,
    (x) => [110 + (x % 2) * 22, 110, 120, 255],
    (x, y) => x >= 15 && x < 32 && y >= 10 && y < 30,
  );
  const level = makeLevel(fixture);
  const guide = fixture.expected.slice();
  const matches = new Int32Array(level.mask.length);
  for (const p of level.holes) {
    matches[p] = p + 20;
    guide[p * 4] = encodeColor(linearChannel(guide, p * 4, 0) - 0.09, 1);
  }
  const result = blendEdges({ level, matches, guide }, () => {});
  const p = 20 * width + 15;
  expect(difference(result, fixture.expected, p)).toBeLessThan(
    difference(guide, fixture.expected, p) / 4,
  );
  const feathered = guide.slice();
  for (let c = 0; c < 3; c++) {
    feathered[p * 4 + c] = 0.35 * guide[p * 4 + c]! + 0.65 * fixture.pixels[p * 4 + c]!;
  }
  expect(difference(result, fixture.expected, p)).toBeLessThan(
    difference(feathered, fixture.expected, p) / 8,
  );
  const gradient = (pixels: Uint8ClampedArray) =>
    linearChannel(pixels, (p + 2) * 4, 0) - linearChannel(pixels, (p + 3) * 4, 0);
  expect(gradient(result)).toBeCloseTo(gradient(guide), 2);
});
