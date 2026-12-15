import { expect, it } from 'vitest';
import { compileAdjustment, neutral } from '../../src/lib/adjustments/apply';
import { curveTable } from '../../src/lib/adjustments/curves';
import {
  defaults,
  names,
  validAdjustment,
  type Kind,
  type Adjustment,
} from '../../src/lib/adjustments/model';
const pixels = new Uint8ClampedArray([153, 106, 82, 140, 0, 0, 0, 0, 0, 255, 255, 255]);
it('各类型参数可校验，默认值保持像素及透明度', () => {
  for (const kind of Object.keys(names) as Kind[]) {
    const a = defaults(kind);
    expect(validAdjustment(a)).toBe(true);
    expect(neutral(a)).toBe(kind !== 'invert');
    if (kind !== 'invert') expect(compileAdjustment(a)(pixels)).toEqual(pixels);
  }
});
it('曲线穿过控制点，极值两侧不越界', () => {
  const t = curveTable([
    [0, 5],
    [30, 200],
    [90, 15],
    [255, 60],
  ]);
  expect([t[0], t[30], t[90], t[255]]).toEqual([5, 200, 15, 60]);
  expect(Math.max(...t)).toBe(200);
  expect(
    validAdjustment({
      kind: 'curves',
      channels: Array(4).fill([
        [0, 0],
        [0, 1],
        [255, 255],
      ]),
    }),
  ).toBe(false);
});
it('分色只影响目标范围，青色与透明区域不变', () => {
  const a = defaults('hueSaturation');
  if (a.kind !== 'hueSaturation') throw Error();
  a.ranges[0] = [120, 0, 0];
  const out = compileAdjustment(a)(pixels);
  expect(out[1]).toBeGreaterThan(pixels[1]!);
  expect(out.slice(3)).toEqual(pixels.slice(3));
});
it('自然饱和度、色彩平衡与色阶产生可见变化', () => {
  for (const a of [
    { kind: 'vibrance', vibrance: 90, saturation: 0 },
    {
      kind: 'colorBalance',
      tones: [
        [10, 0, 0],
        [50, 0, 0],
        [0, 0, 0],
      ],
      preserve: true,
    },
    { kind: 'levels', channels: Array(4).fill([0, 2, 255, 0, 255]) },
  ] as Adjustment[]) {
    const out = compileAdjustment(a)(pixels);
    expect(out[0]).toBeGreaterThan(pixels[0]!);
    expect(out[3]).toBe(140);
  }
});
