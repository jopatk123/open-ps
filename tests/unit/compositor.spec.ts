// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Compositor } from '../../src/canvas/Compositor';
import { Document } from '../../src/document/Document';
import { Layer } from '../../src/document/Layer';
import {
  createSurface,
  fillSurface,
  isSoftwareCanvas,
  readPixels,
  writePixels,
} from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';
import { compositeLayers, type LivePaint } from '../../src/document/ops/compositeLayers';

describe('Compositor', () => {
  it('正片叠底叠在白底上保持源色，透明底不压黑', () => {
    const bg = new Layer({ name: '背景', width: 2, height: 2, fill: RGBA_WHITE });
    const fg = new Layer({
      name: '红',
      width: 1,
      height: 1,
      fill: { r: 255, g: 0, b: 0, a: 255 },
      blendMode: 'multiply',
    });
    const dest = createSurface(2, 2);
    compositeLayers([bg, fg], dest, { x: 0, y: 0, width: 2, height: 2 });
    expect([...readPixels(dest, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      255, 0, 0, 255,
    ]);

    const hole = new Layer({ name: '透明', width: 2, height: 2 });
    const stamp = new Layer({
      name: '红',
      width: 1,
      height: 1,
      fill: { r: 255, g: 0, b: 0, a: 255 },
      blendMode: 'multiply',
    });
    const overClear = createSurface(2, 2);
    compositeLayers([hole, stamp], overClear, { x: 0, y: 0, width: 2, height: 2 });
    expect([...readPixels(overClear, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      255, 0, 0, 255,
    ]);
  });

  it('自下而上合成，隐藏层跳过，不透明度做 src-over', () => {
    const bg = new Layer({ name: '背景', width: 4, height: 4, fill: RGBA_WHITE });
    const fg = new Layer({
      name: '红',
      width: 2,
      height: 2,
      x: 1,
      y: 1,
      fill: { r: 255, g: 0, b: 0, a: 255 },
    });
    fg.opacity = 0.5;
    const hidden = new Layer({
      name: '隐藏',
      width: 4,
      height: 4,
      fill: { r: 0, g: 0, b: 255, a: 255 },
      visible: false,
    });
    const dest = createSurface(4, 4);
    compositeLayers([bg, hidden, fg], dest, { x: 0, y: 0, width: 4, height: 4 });
    expect(isSoftwareCanvas(dest)).toBe(true);

    const corner = readPixels(dest, { x: 0, y: 0, width: 1, height: 1 }).data;
    expect([...corner]).toEqual([255, 255, 255, 255]);

    const mid = readPixels(dest, { x: 1, y: 1, width: 1, height: 1 }).data;
    expect(mid[0]).toBe(255);
    expect(mid[1]).toBe(128);
    expect(mid[2]).toBe(128);
    expect(mid[3]).toBe(255);
  });

  it('脏矩形外的像素保持不变', () => {
    const bg = new Layer({ name: '背景', width: 4, height: 4, fill: RGBA_WHITE });
    const dest = createSurface(4, 4);
    fillSurface(dest, { r: 0, g: 255, b: 0, a: 255 });
    compositeLayers([bg], dest, { x: 0, y: 0, width: 2, height: 2 });
    expect([...readPixels(dest, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      255, 255, 255, 255,
    ]);
    expect([...readPixels(dest, { x: 3, y: 3, width: 1, height: 1 }).data]).toEqual([
      0, 255, 0, 255,
    ]);
  });

  it('structure 事件会把整张缓存标脏', () => {
    const layer = new Layer({ name: '背景', width: 2, height: 2, fill: RGBA_WHITE });
    const doc = new Document({ name: 't', width: 2, height: 2, layers: [layer] });
    const c = new Compositor(doc);
    c.composite();
    layer.opacity = 0.25;
    doc.notifyStructure();
    const out = c.composite();
    const px = readPixels(out, { x: 0, y: 0, width: 1, height: 1 }).data;
    expect(px[3]).toBe(64);
    c.dispose();
  });

  it('像素事件更新局部缓存，尺寸变化后重新合成', () => {
    const layer = new Layer({ name: '背景', width: 2, height: 2, fill: RGBA_WHITE });
    const doc = new Document({ name: 't', width: 2, height: 2, layers: [layer] });
    const c = new Compositor(doc);
    const cache = c.composite();
    const rect = { x: 1, y: 1, width: 1, height: 1 };
    const image = readPixels(layer.surface, rect);
    image.data.set([255, 0, 0, 255]);
    writePixels(layer.surface, image, rect.x, rect.y);
    doc.events.emit('pixels', { layerId: layer.id, rect });
    expect(c.composite()).toBe(cache);
    expect([...readPixels(cache, rect).data]).toEqual([255, 0, 0, 255]);

    doc.width = 3;
    doc.notifyStructure();
    const resized = c.composite();
    expect(resized.width).toBe(3);
    expect([...readPixels(resized, rect).data]).toEqual([255, 0, 0, 255]);
    expect([...readPixels(resized, { ...rect, x: 2 }).data]).toEqual([0, 0, 0, 0]);
    c.dispose();
  });

  it('半透明图层的笔触预览只应用一次图层不透明度且不写入缓存', () => {
    const layer = new Layer({ name: '背景', width: 2, height: 2, fill: RGBA_WHITE });
    const doc = new Document({ name: 't', width: 2, height: 2, layers: [layer] });
    layer.opacity = 0.5;
    const c = new Compositor(doc);
    c.composite();
    const live: LivePaint = {
      type: 'brush',
      layerId: layer.id,
      rect: { x: 0, y: 0, width: 1, height: 1 },
      coverageRect: { x: 0, y: 0, width: 1, height: 1 },
      coverage: new Uint8Array([255]),
      color: { r: 0, g: 0, b: 0, a: 255 },
      opacity: 1,
    };
    const patch = c.compositeLive(live);
    expect(patch).not.toBeNull();
    expect([...readPixels(patch!.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      0, 0, 0, 128,
    ]);
    expect([...readPixels(c.cache, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      255, 255, 255, 128,
    ]);
    c.dispose();
  });

  it('仿制预览按快照插值且不写入缓存', () => {
    const layer = new Layer({ name: '背景', width: 2, height: 2, fill: RGBA_WHITE });
    writePixels(
      layer.surface,
      { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1 },
      0,
      0,
    );
    const doc = new Document({ name: 't', width: 2, height: 2, layers: [layer] });
    const c = new Compositor(doc);
    c.composite();
    const source = readPixels(layer.surface, { x: 0, y: 0, width: 2, height: 2 });
    const live: LivePaint = {
      type: 'clone',
      layerId: layer.id,
      rect: { x: 1, y: 0, width: 1, height: 1 },
      coverageRect: { x: 1, y: 0, width: 1, height: 1 },
      coverage: new Uint8Array([255]),
      source,
      sourceOrigin: { x: 0, y: 0 },
      offset: { x: -1, y: 0 },
      opacity: 1,
    };
    const patch = c.compositeLive(live);
    expect(patch).not.toBeNull();
    expect([...readPixels(patch!.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      255, 0, 0, 255,
    ]);
    expect([...readPixels(c.cache, { x: 1, y: 0, width: 1, height: 1 }).data]).toEqual([
      255, 255, 255, 255,
    ]);
    c.dispose();
  });
});
