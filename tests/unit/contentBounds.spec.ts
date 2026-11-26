// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Layer } from '../../src/document/Layer';
import { writePixels } from '../../src/document/surface';
import {
  layerContentBounds,
  opaquePixelBounds,
  spriteContentBounds,
} from '../../src/tools/move/contentBounds';

describe('contentBounds', () => {
  it('全透明没有包围盒', () => {
    expect(opaquePixelBounds({ data: new Uint8ClampedArray(16), width: 2, height: 2 })).toBeNull();
  });

  it('按非零 Alpha 收紧包围盒', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    data[4 * 5 + 3] = 10;
    data[4 * 10 + 3] = 255;
    expect(opaquePixelBounds({ data, width: 4, height: 4 })).toEqual({
      x: 1,
      y: 1,
      width: 2,
      height: 2,
    });
  });

  it('图层内容盒加上原点偏移，并按修订缓存', () => {
    const layer = new Layer({ name: 'a', width: 4, height: 4, x: 8, y: 6 });
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1 },
      1,
      2,
    );
    expect(layerContentBounds(layer, 1)).toEqual({ x: 9, y: 8, width: 1, height: 1 });
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([0, 255, 0, 255]), width: 1, height: 1 },
      3,
      0,
    );
    expect(layerContentBounds(layer, 1)).toEqual({ x: 9, y: 8, width: 1, height: 1 });
    expect(layerContentBounds(layer, 2)).toEqual({ x: 9, y: 6, width: 3, height: 3 });
  });

  it('浮动像素内容盒相对精灵矩形', () => {
    const pixels = { data: new Uint8ClampedArray(2 * 2 * 4), width: 2, height: 2 };
    pixels.data[7] = 255;
    expect(spriteContentBounds({ x: 10, y: 4, width: 2, height: 2 }, pixels)).toEqual({
      x: 11,
      y: 4,
      width: 1,
      height: 1,
    });
  });
});
