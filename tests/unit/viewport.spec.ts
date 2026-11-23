// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createViewState,
  formatZoomPercent,
  nextZoomStop,
  parseZoomPercent,
  Viewport,
  ZOOM_STOPS,
} from '../../src/canvas/Viewport';

function vp(w = 800, h = 600, docW = 400, docH = 300): Viewport {
  const v = new Viewport(createViewState(1), docW, docH);
  v.state.fitted = true;
  v.setHostSize(w, h, 2);
  v.state.zoom = 1;
  v.centerDocument();
  return v;
}

describe('Viewport 数学（PRODUCT §5.2）', () => {
  it('档位表完整，下一档/上一档夹在边界', () => {
    expect(ZOOM_STOPS[0]).toBe(1 / 16);
    expect(ZOOM_STOPS.at(-1)).toBe(32);
    expect(nextZoomStop(1, 1)).toBe(2);
    expect(nextZoomStop(1, -1)).toBe(2 / 3);
    expect(nextZoomStop(32, 1)).toBe(32);
    expect(nextZoomStop(1 / 16, -1)).toBe(1 / 16);
  });

  it('缩放文案与解析', () => {
    expect(formatZoomPercent(1)).toBe('100');
    expect(formatZoomPercent(2 / 3)).toBe('66.67');
    expect(formatZoomPercent(1 / 12)).toBe('8.33');
    expect(parseZoomPercent('150%')).toBe(150);
    expect(parseZoomPercent('  80 ')).toBe(80);
    expect(parseZoomPercent('abc')).toBeNull();
    expect(parseZoomPercent('3,200.00%')).toBe(3200);
    expect(parseZoomPercent('1%0')).toBeNull();
    expect(parseZoomPercent('1,5')).toBeNull();
    expect(parseZoomPercent('0x10')).toBeNull();
  });

  it('按档缩放跳过显示百分比相同的档位', () => {
    expect(nextZoomStop(0.6667, -1)).toBe(1 / 2);
    expect(nextZoomStop(0.66666, 1)).toBe(1);
    expect(nextZoomStop(0.6666, 1)).toBe(2 / 3);
  });

  it('屏幕 ↔ 文档坐标互逆', () => {
    const v = vp();
    const s = v.toScreen({ x: 10, y: 20 });
    const d = v.toDoc(s);
    expect(d.x).toBeCloseTo(10);
    expect(d.y).toBeCloseTo(20);
  });

  it('以指针为中心缩放：指针下的文档点不变', () => {
    const v = vp();
    const pointer = { x: 100, y: 80 };
    const before = v.toDoc(pointer);
    v.zoomAround(pointer, 2);
    const after = v.toDoc(pointer);
    expect(v.zoom).toBe(2);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('适合窗口不超过 maxZoom，并居中', () => {
    const v = new Viewport(createViewState(1), 2000, 1000);
    v.setHostSize(400, 300, 1);
    expect(v.zoom).toBeLessThanOrEqual(1);
    expect(v.zoom).toBeCloseTo(Math.min((400 - 80) / 2000, (300 - 80) / 1000));
    expect(v.state.fitted).toBe(true);
    const left = v.panX;
    const right = v.cssWidth - (v.panX + v.docWidth * v.zoom);
    expect(Math.abs(left - right)).toBeLessThan(1);
  });

  it('Ctrl+0 可超过 100%；实际像素回到 100%', () => {
    const v = new Viewport(createViewState(1), 40, 30);
    v.state.fitted = true;
    v.setHostSize(800, 600, 1);
    v.fitToWindow();
    expect(v.zoom).toBeGreaterThan(1);
    v.actualPixels();
    expect(v.zoom).toBe(1);
  });

  it('平移不能把画布完全拖出视口', () => {
    const v = vp(200, 200, 80, 80);
    v.panBy(10_000, 10_000);
    const w = v.docWidth * v.zoom;
    const h = v.docHeight * v.zoom;
    expect(v.panX + w).toBeGreaterThan(0);
    expect(v.panY + h).toBeGreaterThan(0);
    expect(v.panX).toBeLessThan(v.cssWidth);
    expect(v.panY).toBeLessThan(v.cssHeight);
  });

  it('可见文档矩形是视口与画布的交集', () => {
    const v = vp(200, 100, 400, 300);
    v.state.panX = -50;
    v.state.panY = -20;
    const vis = v.visibleDocRect();
    expect(vis).toEqual({ x: 50, y: 20, width: 200, height: 100 });
  });

  it('位图尺寸乘以 DPR', () => {
    const v = vp(100, 50, 10, 10);
    expect(v.dpr).toBe(2);
    expect(v.bitmapWidth).toBe(200);
    expect(v.bitmapHeight).toBe(100);
  });

  it('狭小视口也能居中，平移边界不会反转', () => {
    const v = vp(30, 20, 40, 30);
    expect(v.panX).toBe(-5);
    expect(v.panY).toBe(-5);
    v.panBy(100, 100);
    expect(v.panX).toBe(0);
    expect(v.panY).toBe(0);
    v.panBy(-100, -100);
    expect(v.panX).toBe(-10);
    expect(v.panY).toBe(-10);
  });
});
