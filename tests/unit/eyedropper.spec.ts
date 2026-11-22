// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rgbToHex } from '../../src/lib/color';
import { createDocument } from '../../src/document/createDocument';
import { fillSurface } from '../../src/document/surface';
import { sampleSurface } from '../../src/tools/eyedropper/sample';
import { EyedropperTool } from '../../src/tools/eyedropper/EyedropperTool';
import { pointer, toolContext } from './toolContext';

describe('吸管', () => {
  it('取样点读取图层像素', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    fillSurface(d.activeLayer!.surface, { r: 10, g: 20, b: 30, a: 255 });
    expect(sampleSurface(d.activeLayer!.surface, 1, 1, 'point')).toEqual({
      r: 10,
      g: 20,
      b: 30,
      a: 255,
    });
  });

  it('点击把前景色设为取样结果', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    fillSurface(d.activeLayer!.surface, { r: 12, g: 34, b: 56, a: 255 });
    let fg = '#000000';
    const tool = new EyedropperTool();
    const ctx = toolContext(d, {
      sampleColor: () => sampleSurface(d.activeLayer!.surface, 0, 0, 'point'),
      setForeground(hex) {
        fg = hex;
      },
    });
    tool.pointerDown(pointer(0, 0), ctx);
    tool.pointerUp(pointer(0, 0), ctx);
    expect(fg).toBe(rgbToHex({ r: 12, g: 34, b: 56 }));
    expect(d.history.canUndo).toBe(false);
  });
});
