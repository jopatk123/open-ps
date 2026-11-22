// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  aabbOf,
  applyRotate,
  applyScale,
  boxFromRect,
  integerTranslation,
  snapRotation,
} from '../../src/lib/affine';

describe('自由变换仿射框', () => {
  const src = { x: 0, y: 0, width: 4, height: 4 };
  const box = boxFromRect(src);

  it('从对角手柄缩放时对边角固定', () => {
    const next = applyScale(box, 'se', { x: 8, y: 8 }, { alt: false, shift: false, aspect: 1 });
    expect(aabbOf(next)).toEqual({ x: 0, y: 0, width: 8, height: 8 });
  });

  it('Alt 以中心缩放', () => {
    const next = applyScale(box, 'se', { x: 6, y: 6 }, { alt: true, shift: false, aspect: 1 });
    expect(aabbOf(next)).toEqual({ x: -2, y: -2, width: 8, height: 8 });
  });

  it('Shift 对角保持宽高比', () => {
    const next = applyScale(box, 'se', { x: 8, y: 5 }, { alt: false, shift: true, aspect: 1 });
    expect(Math.abs(next.width)).toBeCloseTo(Math.abs(next.height));
    expect(aabbOf(next).x).toBe(0);
    expect(aabbOf(next).y).toBe(0);
  });

  it('旋转可按 15° 吸附', () => {
    const rotated = applyRotate(box, { x: 4, y: 2 }, { x: 2, y: 4 }, false);
    expect(rotated.rotation).toBeCloseTo(Math.PI / 2);
    expect(snapRotation((14 * Math.PI) / 180)).toBeCloseTo(Math.PI / 12);
  });

  it('直角旋转后的对齐边缘不产生多余像素', () => {
    const start = boxFromRect({ x: 0, y: 0, width: 32, height: 8 });
    expect(aabbOf({ ...start, rotation: Math.PI / 2 })).toEqual({
      x: 12,
      y: -12,
      width: 8,
      height: 32,
    });
  });

  it.each([false, true])('Shift 单边缩放使用原始宽高比，Alt=%s', (alt) => {
    const start = { ...box, width: 8, height: 2 };
    const options = { alt, shift: true, aspect: 1 };
    const next = applyScale(start, 'e', { x: 9, y: 2 }, options);
    expect(next.width).toBe(next.height);
  });

  it('Shift 缩到最小时保持非正方形的宽高比', () => {
    const start = boxFromRect({ x: 0, y: 0, width: 8, height: 2 });
    const next = applyScale(start, 'se', { x: 0, y: 0 }, { alt: false, shift: true, aspect: 4 });
    expect([next.width, next.height]).toEqual([4, 1]);
  });

  it('仅整数平移时不需要重采样', () => {
    expect(integerTranslation({ ...box, cx: 4, cy: 5 }, src)).toEqual({ x: 2, y: 3 });
    expect(integerTranslation({ ...box, width: 5 }, src)).toBeNull();
    expect(integerTranslation({ ...box, rotation: 0.1 }, src)).toBeNull();
  });
});
