import type { Point } from '../../lib/geometry';

import type { PathAnchor } from '../../document/workPath';
export type { PathAnchor } from '../../document/workPath';

export function straightAnchor(point: Point): PathAnchor {
  return { point: { x: point.x, y: point.y }, inHandle: null, outHandle: null };
}
