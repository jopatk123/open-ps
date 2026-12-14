// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { defaultEffects, resolveEffects } from '../../src/document/textEffects';
import { LayerSurfaceSizeError } from '../../src/document/ops/canvasGeometry';
import {
  layoutText,
  renderText,
  resolveTextStyle,
  textEditAnchor,
  textSurfaceOrigin,
} from '../../src/document/ops/renderText';
import { readPixels } from '../../src/document/surface';

const base = {
  content: 'ab\nc',
  fontFamily: 'sans-serif',
  fontSizePx: 10,
  color: { r: 0, g: 0, b: 0, a: 255 },
  align: 'center' as const,
};

describe('文字排版与栅格化', () => {
  it('按对齐计算行位置与表面原点', () => {
    const layout = layoutText(base, (line) => line.length * 10);
    expect(layout.width).toBe(24);
    expect(layout.padX).toBe(2);
    expect(layout.padY).toBe(2);
    expect(layout.lines[0]?.x).toBe(2);
    expect(layout.lines[1]?.x).toBe(7);
    const origin = textSurfaceOrigin({ x: 50, y: 10 }, layout, 'center');
    expect(origin).toEqual({ x: 38, y: 8 });
  });

  it('缺省样式补齐默认值且不改原 content', () => {
    const source = { ...base, content: 'Hi' };
    const style = resolveTextStyle(source);
    expect(style.leadingPx).toBeNull();
    expect(style.tracking).toBe(0);
    expect(style.scaleX).toBe(100);
    expect(style.fauxBold).toBe(false);
    expect(source.content).toBe('Hi');
  });

  it('正负字距改变行宽，末字不加尾距', () => {
    const source = { ...base, content: 'ab', align: 'left' as const, tracking: 1000 };
    const plus = layoutText(source, (line) => line.length * 10);
    const zero = layoutText({ ...source, tracking: 0 }, (line) => line.length * 10);
    const minus = layoutText({ ...source, tracking: -500 }, (line) => line.length * 10);
    expect(plus.lines[0]?.width).toBe((zero.lines[0]?.width ?? 0) + 10);
    expect(minus.lines[0]?.width).toBe((zero.lines[0]?.width ?? 0) - 5);
  });

  it('手动行距改变高度，自动行距随垂直缩放', () => {
    const auto = layoutText({ ...base, content: 'a\nb' }, () => 10);
    const custom = layoutText({ ...base, content: 'a\nb', leadingPx: 40 }, () => 10);
    const scaled = layoutText({ ...base, content: 'a\nb', scaleY: 200 }, () => 10);
    expect(custom.height).toBeGreaterThan(auto.height);
    expect(scaled.lineHeight).toBe(auto.lineHeight * 2);
  });

  it('行距小于字高时仍保留末行的文字和下划线', () => {
    const { surface, layout } = renderText({
      ...base,
      content: 'A\nB',
      fontSizePx: 24,
      leadingPx: 2,
      scaleY: 200,
      underline: true,
    });
    expect(layout.lines.map((line) => line.y)).toEqual([layout.padY, layout.padY + 2]);
    const underlineY = Math.ceil(layout.padY + 2 + 48 * 0.92);
    expect(
      readPixels(surface, { x: layout.padX + 2, y: underlineY, width: 1, height: 1 }).data[3],
    ).toBeGreaterThan(0);
  });

  it('字距为 -1000 时为反向排列的字素保留空间', () => {
    const { surface, layout } = renderText({
      ...base,
      content: 'abcd',
      align: 'left',
      fontSizePx: 20,
      tracking: -1000,
    });
    const line = layout.lines[0]!;
    expect(line.width).toBeGreaterThan(20);
    expect(line.glyphs?.map((glyph) => glyph.x)).toEqual([24, 16, 8, 0]);
    for (const x of [line.x + 2, line.x + 26]) {
      expect(
        readPixels(surface, { x, y: line.y + 5, width: 1, height: 1 }).data[3],
      ).toBeGreaterThan(0);
    }
  });

  it('水平缩放放大表面宽度；全大写只影响排版', () => {
    const raw = layoutText({ ...base, content: 'ab', align: 'left' }, (line) => line.length * 10);
    const wide = layoutText(
      { ...base, content: 'ab', align: 'left', scaleX: 200 },
      (line) => line.length * 10,
    );
    expect(wide.lines[0]?.width).toBe((raw.lines[0]?.width ?? 0) * 2);
    const capsSource = { ...base, content: 'hi', allCaps: true };
    layoutText(capsSource, (line) => line.length * 10);
    expect(capsSource.content).toBe('hi');
  });

  it('锚点与 padding 对同一样式稳定', () => {
    const { surface, layout } = renderText({ ...base, content: 'A', align: 'left' });
    const layer = {
      x: 10,
      y: 20,
      surface,
      text: { ...base, content: 'A', align: 'left' as const },
    };
    const anchor = textEditAnchor(layer);
    const origin = textSurfaceOrigin(anchor, layout, 'left');
    expect(origin).toEqual({ x: 10, y: 20 });
  });

  it('居中文字的宽度奇偶变化时水平锚点保持不动', () => {
    const anchor = { x: 50, y: 30 };
    for (const width of [11, 12, 11]) {
      const layout = layoutText(base, () => width);
      const origin = textSurfaceOrigin(anchor, layout, 'center');
      expect(textEditAnchor({ ...origin, surface: layout, text: base })).toEqual(anchor);
      const line = layout.lines[0]!;
      expect(origin.x + line.x + line.width / 2).toBe(anchor.x);
    }
  });

  it('旧工程效果默认关闭，调整效果不会移动文字锚点', () => {
    expect(resolveTextStyle(base).effects).toEqual(defaultEffects);
    const anchor = { x: 47, y: 39 };
    const effects = resolveEffects({
      stroke: true,
      strokeWidth: 3,
      shadow: true,
      shadowAngle: 180,
      shadowDistance: 12,
      shadowBlur: 5,
      background: true,
      padding: 9,
    });
    for (const align of ['left', 'center', 'right'] as const) {
      const text = { ...base, align, effects };
      const layout = layoutText(text, () => 20);
      const origin = textSurfaceOrigin(anchor, layout, align);
      expect(layout.padX).toBeGreaterThanOrEqual(25);
      expect(layout.padY).toBeGreaterThanOrEqual(13);
      expect(textEditAnchor({ ...origin, surface: layout, text })).toEqual(anchor);
    }
  });

  it('异常效果参数限制范围并拒绝非法颜色', () => {
    expect(
      resolveEffects({
        strokeWidth: -1,
        shadowBlur: Infinity,
        backgroundColor: 'invalid',
        shadowAngle: 999,
      }),
    ).toMatchObject({
      strokeWidth: 1,
      shadowBlur: 6,
      backgroundColor: '#000000',
      shadowAngle: 360,
    });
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

  it('超 8192 边长抛 LayerSurfaceSizeError', () => {
    expect(() =>
      layoutText({ ...base, content: 'A\n'.repeat(900), fontSizePx: 1000 }, () => 10),
    ).toThrow(LayerSurfaceSizeError);
  });
});
