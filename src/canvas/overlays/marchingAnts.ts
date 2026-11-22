import type { Selection } from '../../document/Selection';
import type { Viewport } from '../Viewport';

const cache = new WeakMap<Selection, Float32Array>();

/** 返回文档坐标下的边界线段 [x1,y1,x2,y2,...]。 */
export function selectionOutline(sel: Selection): Float32Array {
  const hit = cache.get(sel);
  if (hit) return hit;
  const segs: number[] = [];
  const { width: w, height: h, mask, bounds } = sel;
  const x0 = bounds.x;
  const y0 = bounds.y;
  const x1 = bounds.x + bounds.width;
  const y1 = bounds.y + bounds.height;
  const selected = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return mask[y * w + x] !== 0;
  };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!selected(x, y)) continue;
      if (!selected(x, y - 1)) segs.push(x, y, x + 1, y);
      if (!selected(x, y + 1)) segs.push(x, y + 1, x + 1, y + 1);
      if (!selected(x - 1, y)) segs.push(x, y, x, y + 1);
      if (!selected(x + 1, y)) segs.push(x + 1, y, x + 1, y + 1);
    }
  }
  const arr = new Float32Array(segs);
  cache.set(sel, arr);
  return arr;
}

export function drawMarchingAnts(
  ctx: CanvasRenderingContext2D,
  sel: Selection,
  viewport: Viewport,
  dashOffset: number,
): void {
  if (sel.isEmpty()) return;
  const outline = selectionOutline(sel);
  if (outline.length === 0) return;
  ctx.save();
  ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  ctx.translate(viewport.panX, viewport.panY);
  ctx.scale(viewport.zoom, viewport.zoom);
  ctx.beginPath();
  for (let i = 0; i < outline.length; i += 4) {
    ctx.moveTo(outline[i]!, outline[i + 1]!);
    ctx.lineTo(outline[i + 2]!, outline[i + 3]!);
  }
  const z = viewport.zoom;
  ctx.lineWidth = 1 / z;
  ctx.setLineDash([4 / z, 4 / z]);
  ctx.strokeStyle = '#ffffff';
  ctx.lineDashOffset = dashOffset / z;
  ctx.stroke();
  ctx.strokeStyle = '#000000';
  ctx.lineDashOffset = (dashOffset + 4) / z;
  ctx.stroke();
  ctx.restore();
}
