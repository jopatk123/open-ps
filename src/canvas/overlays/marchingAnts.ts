import type { Selection } from '../../document/Selection';
import type { Point } from '../../lib/geometry';
import type { Viewport } from '../Viewport';

const cache = new WeakMap<Selection, Float32Array>();

/** 返回文档坐标下的边界线段 [x1,y1,x2,y2,...]。 */
export function selectionOutline(sel: Selection): Float32Array {
  const hit = cache.get(sel);
  if (hit) return hit;
  const segs: number[] = [];
  if (sel.isRectangular) {
    const { x, y, width, height } = sel.bounds;
    const right = x + width;
    const bottom = y + height;
    segs.push(x, y, right, y, x, bottom, right, bottom, x, y, x, bottom, right, y, right, bottom);
  } else if (!sel.isEmpty()) {
    appendBoundaryRuns(sel, segs, true);
    appendBoundaryRuns(sel, segs, false);
  }
  const arr = new Float32Array(segs);
  cache.set(sel, arr);
  return arr;
}

/** 合并同一条边上的相邻线段，让虚线相位沿整段连续推进。 */
function appendBoundaryRuns(sel: Selection, segments: number[], horizontal: boolean): void {
  const { x, y, width, height } = sel.bounds;
  const alongStart = horizontal ? x : y;
  const alongEnd = alongStart + (horizontal ? width : height);
  const acrossStart = horizontal ? y : x;
  const acrossEnd = acrossStart + (horizontal ? height : width);
  for (let across = acrossStart; across <= acrossEnd; across++) {
    let start = alongStart;
    let side = 0;
    for (let along = alongStart; along <= alongEnd; along++) {
      let next = 0;
      if (along < alongEnd) {
        const before = horizontal
          ? sel.outlineAt(along, across - 1)
          : sel.outlineAt(across - 1, along);
        const after = horizontal ? sel.outlineAt(along, across) : sel.outlineAt(across, along);
        next = Number(after) - Number(before);
      }
      if (side === next) continue;
      if (side !== 0) {
        if (horizontal) segments.push(start, across, along, across);
        else segments.push(across, start, across, along);
      }
      start = along;
      side = next;
    }
  }
}

export function drawMarchingAnts(
  ctx: CanvasRenderingContext2D,
  sel: Selection,
  viewport: Viewport,
  dashOffset: number,
  offset?: Point,
): void {
  if (sel.isEmpty()) return;
  const outline = selectionOutline(sel);
  if (outline.length === 0) return;
  ctx.save();
  ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  ctx.translate(viewport.panX, viewport.panY);
  ctx.scale(viewport.zoom, viewport.zoom);
  if (offset) {
    ctx.beginPath();
    ctx.rect(0, 0, viewport.docWidth, viewport.docHeight);
    ctx.clip();
    ctx.translate(offset.x, offset.y);
  }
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
