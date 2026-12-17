import type { Point } from '../../lib/geometry';

import type { PathAnchor } from '../../document/workPath';
export type { PathAnchor } from '../../document/workPath';

export function straightAnchor(point: Point): PathAnchor {
  return { point: { x: point.x, y: point.y }, inHandle: null, outHandle: null };
}

export function constrain(origin: Point, p: Point): Point {
  const dx = p.x - origin.x,
    dy = p.y - origin.y;
  const angle = (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) * Math.PI) / 4;
  const length = Math.hypot(dx, dy);
  return { x: origin.x + length * Math.cos(angle), y: origin.y + length * Math.sin(angle) };
}

export function setHandle(
  a: PathAnchor,
  kind: 'inHandle' | 'outHandle',
  p: Point,
  independent: boolean,
  create: boolean,
): PathAnchor {
  const other = kind === 'inHandle' ? 'outHandle' : 'inHandle';
  if (independent || (!create && a.corner)) return { ...a, [kind]: p, corner: true };
  const dx = p.x - a.point.x,
    dy = p.y - a.point.y;
  const opposite = a[other];
  const ratio = create
    ? 1
    : opposite
      ? Math.hypot(opposite.x - a.point.x, opposite.y - a.point.y) / (Math.hypot(dx, dy) || 1)
      : 0;
  return {
    ...a,
    [kind]: p,
    [other]: ratio ? { x: a.point.x - ratio * dx, y: a.point.y - ratio * dy } : null,
    corner: false,
  };
}
