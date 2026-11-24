// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  blendImageData,
  isBlendMode,
  resolveBlendMode,
  toCanvasCompositeOp,
  type BlendMode,
} from '../../src/document/ops/blendModes';
import {
  createSurface,
  isSoftwareCanvas,
  readPixels,
  SoftwareCanvas,
  writePixels,
} from '../../src/document/surface';

function pixel(
  mode: BlendMode,
  src: [number, number, number, number],
  dest: [number, number, number, number],
  opacity = 1,
): number[] {
  const canvas = createSurface(1, 1);
  expect(isSoftwareCanvas(canvas)).toBe(true);
  writePixels(canvas, { data: new Uint8ClampedArray(dest), width: 1, height: 1 }, 0, 0);
  blendImageData(
    canvas as SoftwareCanvas,
    { data: new Uint8ClampedArray(src), width: 1, height: 1 },
    0,
    0,
    opacity,
    mode,
  );
  return [...readPixels(canvas, { x: 0, y: 0, width: 1, height: 1 }).data];
}

describe('blendModes', () => {
  it('映射 Canvas 2D 合成运算符并校验枚举', () => {
    expect(toCanvasCompositeOp('normal')).toBe('source-over');
    expect(toCanvasCompositeOp('multiply')).toBe('multiply');
    expect(toCanvasCompositeOp(undefined)).toBe('source-over');
    expect(resolveBlendMode('overlay')).toBe('overlay');
    expect(isBlendMode('dissolve')).toBe(false);
    expect(isBlendMode('normal')).toBe(true);
  });

  it('正常模式半透明红叠白与 src-over 一致', () => {
    expect(pixel('normal', [255, 0, 0, 255], [255, 255, 255, 255], 0.5)).toEqual([
      255, 128, 128, 255,
    ]);
  });

  it('正常模式沿用原有的 8 位通道舍入', () => {
    expect(pixel('normal', [15, 15, 15, 15], [255, 255, 255, 1], 0.5)).toEqual([42, 42, 42, 8]);
  });

  it('软件画布左上裁剪时从源块对应的像素开始取样', () => {
    const canvas = new SoftwareCanvas(2, 2);
    blendImageData(
      canvas,
      {
        data: new Uint8ClampedArray([
          200, 0, 0, 255, 0, 200, 0, 255, 0, 0, 200, 255, 30, 40, 50, 255,
        ]),
        width: 2,
        height: 2,
      },
      -1,
      -1,
      1,
      'multiply',
    );
    expect([...canvas.data]).toEqual([30, 40, 50, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('正片叠底：白底为源色，黑底为黑，透明底回退源色', () => {
    expect(pixel('multiply', [255, 0, 0, 255], [255, 255, 255, 255])).toEqual([255, 0, 0, 255]);
    expect(pixel('multiply', [255, 0, 0, 255], [0, 0, 0, 255])).toEqual([0, 0, 0, 255]);
    expect(pixel('multiply', [255, 0, 0, 255], [0, 0, 0, 0])).toEqual([255, 0, 0, 255]);
  });

  it('滤色、变暗、变亮、差值、排除', () => {
    expect(pixel('screen', [255, 0, 0, 255], [0, 0, 0, 255])).toEqual([255, 0, 0, 255]);
    expect(pixel('darken', [255, 0, 0, 255], [0, 255, 0, 255])).toEqual([0, 0, 0, 255]);
    expect(pixel('lighten', [255, 0, 0, 255], [0, 255, 0, 255])).toEqual([255, 255, 0, 255]);
    expect(pixel('difference', [255, 0, 0, 255], [255, 255, 255, 255])).toEqual([0, 255, 255, 255]);
    expect(pixel('exclusion', [255, 0, 0, 255], [255, 255, 255, 255])).toEqual([0, 255, 255, 255]);
  });

  it('颜色减淡/加深与对比组对不透明像素生效', () => {
    expect(pixel('color-dodge', [128, 128, 128, 255], [128, 128, 128, 255])).toEqual([
      255, 255, 255, 255,
    ]);
    expect(pixel('color-burn', [128, 128, 128, 255], [128, 128, 128, 255])).toEqual([2, 2, 2, 255]);
    expect(pixel('hard-light', [255, 0, 0, 255], [128, 128, 128, 255])[0]).toBe(255);
    expect(pixel('overlay', [255, 0, 0, 255], [128, 128, 128, 255])[0]).toBe(255);
    const soft = pixel('soft-light', [255, 255, 255, 255], [128, 64, 32, 255]);
    expect(soft[0]).toBeGreaterThan(128);
    expect(soft[3]).toBe(255);
  });

  it('颜色组：明度把白叠到红得到白，色相在灰底上不引入饱和度', () => {
    expect(pixel('luminosity', [255, 255, 255, 255], [255, 0, 0, 255])).toEqual([
      255, 255, 255, 255,
    ]);
    expect(pixel('hue', [255, 0, 0, 255], [128, 128, 128, 255])).toEqual([128, 128, 128, 255]);
    const colored = pixel('color', [255, 0, 0, 255], [128, 128, 128, 255]);
    expect(colored[0]).toBeGreaterThan(colored[1]!);
    expect(pixel('saturation', [255, 0, 0, 255], [128, 120, 100, 255])[3]).toBe(255);
  });
});
