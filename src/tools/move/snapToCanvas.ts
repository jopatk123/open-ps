import type { Point, Rect } from '../../lib/geometry';

/** 图层边缘与画布边缘的吸附距离（屏幕像素）。 */
export const SNAP_SCREEN_PX = 8;

export function snapThreshold(zoom: number): number {
  return SNAP_SCREEN_PX / Math.max(zoom, 1e-6);
}

/** 把矩形平移量吸附到画布四边（左右、上下各自取更近的一边）。 */
export function snapOffsetToCanvas(
  rect: Rect,
  offset: Point,
  canvas: { width: number; height: number },
  threshold: number,
): Point {
  return {
    x: offset.x + snapDelta(rect.x + offset.x, rect.width, canvas.width, threshold),
    y: offset.y + snapDelta(rect.y + offset.y, rect.height, canvas.height, threshold),
  };
}

function snapDelta(origin: number, size: number, canvasSize: number, threshold: number): number {
  let best = 0;
  let bestAbs = threshold;
  const consider = (delta: number) => {
    const a = Math.abs(delta);
    if (a <= bestAbs) {
      best = delta;
      bestAbs = a;
    }
  };
  consider(-origin);
  consider(canvasSize - (origin + size));
  return best;
}
