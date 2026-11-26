import { describe, expect, it } from 'vitest';
import {
  layerThumbPixels,
  layerThumbVersion,
  resetLayerThumbsForTests,
  syncLayerThumbVersions,
  thumbDisplaySize,
} from '../../src/app/layerThumbs';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { fillSurface, SoftwareCanvas } from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';

describe('图层缩略图', () => {
  it('按长边缩放到上限', () => {
    expect(thumbDisplaySize(1920, 1080)).toEqual({ width: 30, height: 17 });
    expect(thumbDisplaySize(10, 40)).toEqual({ width: 8, height: 30 });
  });

  it('像素变化或替换表面时提高版本，重命名不提高', () => {
    resetLayerThumbsForTests();
    const doc = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const layer = doc.layers[0]!;
    syncLayerThumbVersions(doc);
    expect(layerThumbVersion(doc.id, layer.id)).toBe(1);
    syncLayerThumbVersions(doc);
    expect(layerThumbVersion(doc.id, layer.id)).toBe(1);
    syncLayerThumbVersions(doc, layer.id);
    expect(layerThumbVersion(doc.id, layer.id)).toBe(2);
    layer.surface = new SoftwareCanvas(8, 8);
    syncLayerThumbVersions(doc);
    expect(layerThumbVersion(doc.id, layer.id)).toBe(3);
  });

  it('从软件表面采样纯色缩略图', () => {
    const surface = new SoftwareCanvas(8, 4);
    fillSurface(surface, { r: 200, g: 10, b: 20, a: 255 });
    const layer = new Layer({ name: '红', width: 8, height: 4, surface });
    const thumb = layerThumbPixels(layer);
    expect(thumb).toMatchObject({ width: 30, height: 15 });
    const i = (7 * 30 + 15) * 4;
    expect([...thumb.data.slice(i, i + 4)]).toEqual([200, 10, 20, 255]);
  });
});
