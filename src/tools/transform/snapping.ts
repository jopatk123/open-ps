import type { Document } from '../../document/Document';
import { isEffectivelyVisible } from '../../document/ops/layerGroups';
import { applyScale, handlePoint, type ScaleHandle, type TransformBox } from '../../lib/affine';
import type { Rect } from '../../lib/geometry';
import { layerContentBounds } from '../move/contentBounds';
import type { Guide } from '../move/snapGuides';

export type Targets = { x: number[]; y: number[] };
export type Alignment = { box: TransformBox; guides: Guide[] };
const EPS = 1e-7;
const SCREEN_DISTANCE = 5;

export function collectTargets(doc: Document): Targets {
  const x = new Set<number>(),
    y = new Set<number>();
  function add(rect: Rect) {
    x.add(rect.x)
      .add(rect.x + rect.width / 2)
      .add(rect.x + rect.width);
    y.add(rect.y)
      .add(rect.y + rect.height / 2)
      .add(rect.y + rect.height);
  }
  add({ x: 0, y: 0, width: doc.width, height: doc.height });
  for (const layer of doc.layers) {
    if (
      layer.id === doc.activeLayerId ||
      !layer.opacity ||
      !isEffectivelyVisible(layer, doc.groups)
    )
      continue;
    const rect = layerContentBounds(layer, doc.history.contentRevision);
    if (rect) add(rect);
  }
  return { x: [...x], y: [...y] };
}

// 不把刚从参考线上移开的对象拉回原位，也不让未拖动的轴跳到附近的参考线。
function nearest(
  points: number[],
  targets: number[],
  travel: number,
  limit: number,
  integer = false,
) {
  let best: number | undefined;
  for (const point of points) {
    for (const target of targets) {
      const delta = target - point;
      if (Math.abs(delta) > limit + EPS || (integer && Math.abs(delta - Math.round(delta)) > EPS))
        continue;
      if (
        Math.abs(delta) > EPS &&
        (Math.abs(travel) < EPS || Math.sign(travel) * (travel + delta) < EPS)
      )
        continue;
      if (best === undefined || Math.abs(delta) < Math.abs(best))
        best = integer ? Math.round(delta) : delta;
    }
  }
  return best;
}

function guidesAt(points: Targets, targets: Targets) {
  const guides: Guide[] = [];
  for (const axis of ['x', 'y'] as const) {
    for (const value of targets[axis]) {
      if (points[axis].some((p) => Math.abs(p - value) < EPS)) guides.push({ axis, value });
    }
  }
  return guides;
}

// 旋转外框用几何边界，不能用面向像素采样、向外取整的 aabbOf。
function anchors(box: TransformBox): Targets {
  const c = Math.cos(box.rotation),
    s = Math.sin(box.rotation);
  const rx = (Math.abs(box.width * c) + Math.abs(box.height * s)) / 2;
  const ry = (Math.abs(box.width * s) + Math.abs(box.height * c)) / 2;
  return { x: [box.cx, box.cx - rx, box.cx + rx], y: [box.cy, box.cy - ry, box.cy + ry] };
}

export function snapMove(
  start: TransformBox,
  box: TransformBox,
  targets: Targets,
  zoom: number,
  constrained: boolean,
): Alignment {
  const points = anchors(box);
  const dx = box.cx - start.cx,
    dy = box.cy - start.cy;
  const limit = SCREEN_DISTANCE / (zoom * (constrained && dx && dy ? Math.SQRT2 : 1));
  const integer = box.rotation === 0 && Number.isInteger(box.width) && Number.isInteger(box.height);
  let x = nearest(points.x, targets.x, dx, limit, integer);
  let y = nearest(points.y, targets.y, dy, limit, integer);
  if (constrained && dx && dy) {
    const sign = Math.sign(dx * dy);
    if (x !== undefined && (y === undefined || Math.abs(x) <= Math.abs(y))) y = x * sign;
    else if (y !== undefined) x = y * sign;
  }
  const aligned = { ...box, cx: box.cx + (x ?? 0), cy: box.cy + (y ?? 0) };
  return { box: aligned, guides: guidesAt(anchors(aligned), targets) };
}

// 边点与等比角点只能沿一条直线移动。比较沿线到达两条参考线的实际距离，
// 再把修正后的抓点交回原缩放算法，保留对角、中心、翻转和最小尺寸约束。
export function snapScale(
  start: TransformBox,
  box: TransformBox,
  handle: ScaleHandle,
  opts: Parameters<typeof applyScale>[3],
  targets: Targets,
  zoom: number,
): Alignment {
  const p = handlePoint(box, handle),
    origin = handlePoint(start, handle);
  const limit = Math.min(SCREEN_DISTANCE / zoom, Math.hypot(p.x - box.cx, p.y - box.cy) / 2);
  let dx = nearest([p.x], targets.x, p.x - origin.x, limit);
  let dy = nearest([p.y], targets.y, p.y - origin.y, limit);
  if (opts.shift || handle.length === 1) {
    const vx = p.x - box.cx,
      vy = p.y - box.cy;
    const length = Math.hypot(vx, vy);
    const tx = dx === undefined || Math.abs(vx) < EPS ? Infinity : dx / vx;
    const ty = dy === undefined || Math.abs(vy) < EPS ? Infinity : dy / vy;
    const t = Math.abs(tx) < Math.abs(ty) ? tx : ty;
    if (Math.abs(t) * length <= limit + EPS) {
      dx = t * vx;
      dy = t * vy;
    } else {
      dx = dy = 0;
    }
  }
  let aligned =
    dx || dy ? applyScale(start, handle, { x: p.x + (dx ?? 0), y: p.y + (dy ?? 0) }, opts) : box;
  // 窄边越过固定点时，只允许用户主动翻转。
  if (aligned.width * box.width < 0 || aligned.height * box.height < 0) aligned = box;
  const actual = handlePoint(aligned, handle);
  return { box: aligned, guides: guidesAt({ x: [actual.x], y: [actual.y] }, targets) };
}

export function snapAngle(angle: number) {
  const step = Math.PI / 4;
  const target = Math.round(angle / step) * step;
  return Math.abs(target - angle) <= Math.PI / 90 ? target : angle;
}
