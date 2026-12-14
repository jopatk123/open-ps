import type { Selection } from '../../document/Selection';
import type { Point } from '../../lib/geometry';
import type { Viewport } from '../Viewport';

// 只保留最近一帧可见区域，避免每份历史选区都附带一张文档尺寸的彩色图。
let cache = new WeakMap<Selection, { key: string; image: ImageData }>();

export function drawSelectionMask(
  g: CanvasRenderingContext2D,
  selection: Selection,
  v: Viewport,
  offset: Point = { x: 0, y: 0 },
) {
  const z = v.zoom * v.dpr,
    left = v.panX * v.dpr,
    top = v.panY * v.dpr;
  const x0 = Math.max(0, Math.floor(left)),
    y0 = Math.max(0, Math.floor(top));
  const w = Math.min(g.canvas.width, Math.ceil(left + selection.width * z)) - x0;
  const h = Math.min(g.canvas.height, Math.ceil(top + selection.height * z)) - y0;
  if (w <= 0 || h <= 0) return;
  const key = [z, left, top, w, h, offset.x, offset.y].join(',');
  let last = cache.get(selection);
  if (last?.key !== key) {
    const image = g.createImageData(w, h);
    const data = image.data;
    for (let y = 0; y < h; y++) {
      const sy = Math.floor((y + y0 + 0.5 - top) / z);
      if (sy < 0 || sy >= selection.height) continue;
      for (let x = 0; x < w; x++) {
        const sx = Math.floor((x + x0 + 0.5 - left) / z);
        if (sx < 0 || sx >= selection.width) continue;
        const i = (y * w + x) * 4;
        data[i] = 255;
        data[i + 3] = (255 - selection.valueAt(sx - offset.x, sy - offset.y)) / 2;
      }
    }
    last = { key, image };
    cache = new WeakMap([[selection, last]]);
  }
  g.putImageData(last.image, x0, y0);
}
