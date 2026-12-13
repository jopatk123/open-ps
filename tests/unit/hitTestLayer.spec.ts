// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { writePixels } from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';
import { LayerGroup } from '../../src/document/LayerGroup';
import { hitTestLayer, layersAt } from '../../src/tools/move/hitTestLayer';

function pixel(r: number, g: number, b: number, a: number) {
  return { data: new Uint8ClampedArray([r, g, b, a]), width: 1, height: 1 };
}

describe('移动工具命中测试', () => {
  it('从上到下命中有内容的可见层，透明、隐藏和零不透明度可点穿', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const overlay = new Layer({ name: '上', width: 8, height: 8, x: 0, y: 0 });
    writePixels(overlay.surface, pixel(255, 0, 0, 255), 1, 1);
    d.insertLayer(overlay, 1);
    const offset = new Layer({ name: '偏', width: 2, height: 2, x: 4, y: 5 });
    writePixels(offset.surface, pixel(0, 255, 0, 255), 0, 0);
    d.insertLayer(offset, 2);

    expect([...layersAt(d, { x: 1.2, y: 1.8 })].map((l) => l.name)).toEqual(['上', '背景']);
    expect(hitTestLayer(d, { x: 1.2, y: 1.8 })?.name).toBe('上');
    expect(hitTestLayer(d, { x: 2, y: 2 })?.name).toBe('背景');
    expect(hitTestLayer(d, { x: 4.4, y: 5.1 })?.name).toBe('偏');

    overlay.visible = false;
    expect(hitTestLayer(d, { x: 1, y: 1 })?.name).toBe('背景');
    overlay.visible = true;
    overlay.opacity = 0;
    expect(hitTestLayer(d, { x: 1, y: 1 })?.name).toBe('背景');
    overlay.opacity = 1;
    writePixels(overlay.surface, pixel(255, 0, 0, 0), 1, 1);
    expect(hitTestLayer(d, { x: 1, y: 1 })?.name).toBe('背景');
    expect(hitTestLayer(d, { x: -1, y: 0 })).toBeNull();
  });

  it('隐藏组内的成员可点穿', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const overlay = new Layer({ name: '上', width: 8, height: 8 });
    writePixels(overlay.surface, pixel(255, 0, 0, 255), 1, 1);
    d.insertLayer(overlay, 1);
    d.setGroups([new LayerGroup({ name: '组', visible: false, memberIds: [overlay.id] })]);
    expect(hitTestLayer(d, { x: 1, y: 1 })?.name).toBe('背景');
  });

  it('只命中画布内的像素，即使图层延伸到了画布外', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 2,
    });
    const layer = new Layer({ name: '上', width: 10, height: 10, x: -1, y: -1, fill: RGBA_WHITE });
    d.insertLayer(layer, 1);

    expect(hitTestLayer(d, { x: 0, y: 0 })).toBe(layer);
    expect(hitTestLayer(d, { x: 7.9, y: 7.9 })).toBe(layer);
    for (const point of [
      { x: -0.1, y: 0 },
      { x: 0, y: -0.1 },
      { x: 8, y: 0 },
      { x: 0, y: 8 },
    ]) {
      expect(hitTestLayer(d, point)).toBeNull();
    }
  });
});
