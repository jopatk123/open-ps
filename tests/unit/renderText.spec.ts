// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutText, renderText, textSurfaceOrigin } from '../../src/document/ops/renderText';
import { readPixels } from '../../src/document/surface';

describe('文字排版与栅格化', () => {
  it('按对齐计算行位置与表面原点', () => {
    const source = {
      content: 'ab\nc',
      fontFamily: 'sans-serif',
      fontSizePx: 10,
      color: { r: 0, g: 0, b: 0, a: 255 },
      align: 'center' as const,
    };
    const layout = layoutText(source, (line) => line.length * 10);
    expect(layout.width).toBe(24);
    expect(layout.lines[0]?.x).toBe(2);
    expect(layout.lines[1]?.x).toBe(7);
    const origin = textSurfaceOrigin({ x: 50, y: 10 }, layout, 'center');
    expect(origin).toEqual({ x: 38, y: 8 });
  });

  it('把文字画进表面', () => {
    const { surface } = renderText({
      content: 'A',
      fontFamily: 'sans-serif',
      fontSizePx: 16,
      color: { r: 255, g: 0, b: 0, a: 255 },
      align: 'left',
    });
    const px = readPixels(surface, { x: 2, y: 2, width: 4, height: 4 }).data;
    expect(px.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
  });
});
