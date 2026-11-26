import type { Point, Rect } from '../../lib/geometry';

/** 图层边缘与画布边缘的吸附距离（屏幕像素）。 */
export const SNAP_SCREEN_PX = 8;

export type SnapEdge = 'left' | 'right' | 'top' | 'bottom';

export interface SnapResult {
  offset: Point;
  edges: SnapEdge[];
}

export function snapThreshold(zoom: number): number {
  return SNAP_SCREEN_PX / Math.max(zoom, 1e-6);
}

/** 把矩形平移量吸附到画布四边（左右、上下各自取更近的一边）。 */
export function snapOffsetToCanvas(
  rect: Rect | null,
  offset: Point,
  canvas: { width: number; height: number },
  threshold: number,
): SnapResult {
  if (!rect) return { offset, edges: [] };
  const x = snapAxis(rect.x + offset.x, rect.width, canvas.width, threshold, 'left', 'right');
  const y = snapAxis(rect.y + offset.y, rect.height, canvas.height, threshold, 'top', 'bottom');
  return {
    offset: { x: offset.x + x.delta, y: offset.y + y.delta },
    edges: [...x.edges, ...y.edges],
  };
}

function snapAxis(
  origin: number,
  size: number,
  canvasSize: number,
  threshold: number,
  start: SnapEdge,
  end: SnapEdge,
): { delta: number; edges: SnapEdge[] } {
  let best = 0;
  let bestAbs = threshold;
  const hits: Array<{ delta: number; edge: SnapEdge }> = [];
  const consider = (delta: number, edge: SnapEdge) => {
    const a = Math.abs(delta);
    if (a > threshold) return;
    hits.push({ delta, edge });
    if (a <= bestAbs) {
      best = delta;
      bestAbs = a;
    }
  };
  consider(-origin, start);
  consider(canvasSize - (origin + size), end);
  return {
    delta: best,
    edges: hits.filter((hit) => hit.delta === best).map((hit) => hit.edge),
  };
}
