import type { Point } from '../lib/geometry';

// 控制柄使用文档绝对坐标。编辑时替换锚点，历史快照共享未改变的锚点。
export interface PathAnchor {
  point: Point;
  inHandle: Point | null;
  outHandle: Point | null;
  corner?: boolean;
}

export interface WorkPath {
  anchors: readonly PathAnchor[];
  closed: boolean;
}

export function mapAnchor(a: PathAnchor, map: (p: Point) => Point): PathAnchor {
  return {
    ...a,
    point: map(a.point),
    inHandle: a.inHandle && map(a.inHandle),
    outHandle: a.outHandle && map(a.outHandle),
  };
}
