import { clamp, type Point, type Rect } from '../../lib/geometry';

/** 从固定锚点向指针方向扩展，靠边时等比缩小。 */
export function ratioRect(
  origin: Point,
  current: Point,
  width: number,
  height: number,
  ratio: number,
  axis: 'x' | 'y' | 'both' = 'both',
): Rect | null {
  const x = clamp(Math.round(origin.x), 0, width);
  const y = clamp(Math.round(origin.y), 0, height);
  const dx = current.x - origin.x,
    dy = current.y - origin.y;
  const desired = Math.max(
    axis === 'y' ? 0 : Math.abs(dx),
    axis === 'x' ? 0 : Math.abs(dy) * ratio,
  );
  const w = Math.min(desired, dx < 0 ? x : width - x, (dy < 0 ? y : height - y) * ratio);
  const rw = Math.round(w),
    rh = Math.round(w / ratio);
  if (!rw || !rh) return null;
  return { x: dx < 0 ? x - rw : x, y: dy < 0 ? y - rh : y, width: rw, height: rh };
}
