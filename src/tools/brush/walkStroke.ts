import type { Point } from '../../lib/geometry';
import { brushSpacing } from './dab';

/** 沿指针轨迹按笔尖间距盖印，carry 为上一段未走完的余量。 */
export function walkStroke(
  stroke: { last: Point; carry: number; size: number },
  to: Point,
  stamp: (at: Point, t: number) => void,
  percent = 12,
): void {
  const from = stroke.last;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return;
  const spacing = brushSpacing(stroke.size, percent);
  let step = Math.max(0, spacing - stroke.carry);
  for (; step <= distance; step += spacing) {
    const t = step / distance;
    stamp({ x: from.x + dx * t, y: from.y + dy * t }, t);
  }
  stroke.carry = Math.max(0, distance - (step - spacing));
  stroke.last = to;
}
