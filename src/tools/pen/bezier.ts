import type { Point } from '../../lib/geometry';
import type { PathAnchor, WorkPath } from '../../document/workPath';

function mix(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function project(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
  const point = mix(a, b, t);
  return { t, distance: Math.hypot(p.x - point.x, p.y - point.y) };
}

// de Casteljau 分割同时用于插点与自适应细分，保留两侧切线。
function split(a: Point, b: Point, c: Point, d: Point, t: number) {
  const ab = mix(a, b, t),
    bc = mix(b, c, t),
    cd = mix(c, d, t);
  const left = mix(ab, bc, t),
    right = mix(bc, cd, t);
  return { ab, left, point: mix(left, right, t), right, cd };
}

export function insertAnchor(path: WorkPath, i: number, t: number): WorkPath {
  const anchors = path.anchors.slice(),
    j = (i + 1) % anchors.length;
  const a = anchors[i]!,
    b = anchors[j]!;
  if (!a.outHandle && !b.inHandle) {
    anchors.splice(i + 1, 0, { point: mix(a.point, b.point, t), inHandle: null, outHandle: null });
  } else {
    const s = split(a.point, a.outHandle ?? a.point, b.inHandle ?? b.point, b.point, t);
    if (a.outHandle) anchors[i] = { ...a, outHandle: s.ab };
    if (b.inHandle) anchors[j] = { ...b, inHandle: s.cd };
    anchors.splice(i + 1, 0, { point: s.point, inHandle: s.left, outHandle: s.right });
  }
  return { ...path, anchors };
}

export function flattenSegment(
  from: PathAnchor,
  to: PathAnchor,
  tolerance: number,
  emit: (p: Point, t: number) => void,
) {
  function visit(
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    start: number,
    end: number,
    depth: number,
  ) {
    if (
      depth >= 14 ||
      // 同时限制参数插值误差，避免共线但非匀速的曲线在点击处插偏。
      (Math.hypot(3 * b.x - 2 * a.x - d.x, 3 * b.y - 2 * a.y - d.y) <= 3 * tolerance &&
        Math.hypot(3 * c.x - a.x - 2 * d.x, 3 * c.y - a.y - 2 * d.y) <= 3 * tolerance)
    ) {
      emit(d, end);
      return;
    }
    const s = split(a, b, c, d, 0.5),
      mid = (start + end) / 2;
    visit(a, s.ab, s.left, s.point, start, mid, depth + 1);
    visit(s.point, s.right, s.cd, d, mid, end, depth + 1);
  }
  if (!from.outHandle && !to.inHandle) emit(to.point, 1);
  else visit(from.point, from.outHandle ?? from.point, to.inHandle ?? to.point, to.point, 0, 1, 0);
}

export function polygon(path: WorkPath): Point[] {
  const points: Point[] = [];
  const { anchors } = path;
  // 建立选区时隐式闭合，包括末端和起点的控制柄。
  anchors.forEach((a, i) =>
    flattenSegment(a, anchors[(i + 1) % anchors.length]!, 0.125, (p) => points.push(p)),
  );
  return points;
}
