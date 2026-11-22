import type { Point } from '../../lib/geometry';

/**
 * 路径锚点。v1 只用 `point` 画折线；`inHandle` / `outHandle` 预留给后续贝塞尔，恒为 null。
 */
export interface PathAnchor {
  point: Point;
  inHandle: Point | null;
  outHandle: Point | null;
}

export function straightAnchor(point: Point): PathAnchor {
  return { point: { x: point.x, y: point.y }, inHandle: null, outHandle: null };
}
