import type { Point, Rect } from './geometry';

export type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type TransformHit = ScaleHandle | 'move' | 'rotate';

export interface TransformBox {
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number;
}

const SNAP = Math.PI / 12;
const UNIT: Record<ScaleHandle, Point> = {
  nw: { x: -0.5, y: -0.5 },
  n: { x: 0, y: -0.5 },
  ne: { x: 0.5, y: -0.5 },
  e: { x: 0.5, y: 0 },
  se: { x: 0.5, y: 0.5 },
  s: { x: 0, y: 0.5 },
  sw: { x: -0.5, y: 0.5 },
  w: { x: -0.5, y: 0 },
};

export const SCALE_HANDLES: readonly ScaleHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function boxFromRect(rect: Rect): TransformBox {
  return {
    cx: rect.x + rect.width / 2,
    cy: rect.y + rect.height / 2,
    width: rect.width,
    height: rect.height,
    rotation: 0,
  };
}

export function localToWorld(box: TransformBox, lx: number, ly: number): Point {
  const cos = Math.cos(box.rotation);
  const sin = Math.sin(box.rotation);
  return { x: box.cx + lx * cos - ly * sin, y: box.cy + lx * sin + ly * cos };
}

export function worldToLocal(box: TransformBox, point: Point): Point {
  return unrotate(point.x - box.cx, point.y - box.cy, box.rotation);
}

export function corners(box: TransformBox): [Point, Point, Point, Point] {
  const hx = box.width / 2;
  const hy = box.height / 2;
  return [
    localToWorld(box, -hx, -hy),
    localToWorld(box, hx, -hy),
    localToWorld(box, hx, hy),
    localToWorld(box, -hx, hy),
  ];
}

export function handlePoint(box: TransformBox, handle: ScaleHandle): Point {
  const u = UNIT[handle];
  return localToWorld(box, u.x * box.width, u.y * box.height);
}

export function aabbOf(box: TransformBox): Rect {
  const pts = corners(box);
  let minX = pts[0].x;
  let minY = pts[0].y;
  let maxX = pts[0].x;
  let maxY = pts[0].y;
  for (let i = 1; i < 4; i++) {
    const p = pts[i]!;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const x = Math.floor(snapPixelEdge(minX));
  const y = Math.floor(snapPixelEdge(minY));
  return {
    x,
    y,
    width: Math.ceil(snapPixelEdge(maxX)) - x,
    height: Math.ceil(snapPixelEdge(maxY)) - y,
  };
}

function snapPixelEdge(value: number): number {
  const integer = Math.round(value);
  return Math.abs(value - integer) < 1e-8 ? integer : value;
}

export function containsLocal(box: TransformBox, point: Point): boolean {
  const local = worldToLocal(box, point);
  return (
    Math.abs(local.x) <= Math.abs(box.width) / 2 && Math.abs(local.y) <= Math.abs(box.height) / 2
  );
}

export function snapRotation(radians: number): number {
  return Math.round(radians / SNAP) * SNAP;
}

export function applyMove(
  box: TransformBox,
  origin: Point,
  current: Point,
  constrain = false,
): TransformBox {
  let dx = current.x - origin.x,
    dy = current.y - origin.y;
  if (constrain) {
    const threshold = Math.tan(Math.PI / 8);
    if (Math.abs(dy) < Math.abs(dx) * threshold) dy = 0;
    else if (Math.abs(dx) < Math.abs(dy) * threshold) dx = 0;
    else {
      const distance = Math.round((Math.abs(dx) + Math.abs(dy)) / 2);
      dx = Math.sign(dx) * distance;
      dy = Math.sign(dy) * distance;
    }
  }
  return { ...box, cx: box.cx + Math.round(dx), cy: box.cy + Math.round(dy) };
}

export function applyRotate(
  box: TransformBox,
  origin: Point,
  current: Point,
  snap: boolean,
): TransformBox {
  const a0 = Math.atan2(origin.y - box.cy, origin.x - box.cx);
  const a1 = Math.atan2(current.y - box.cy, current.x - box.cx);
  let rotation = box.rotation + (a1 - a0);
  if (snap) rotation = snapRotation(rotation);
  return { ...box, rotation };
}

export function applyScale(
  start: TransformBox,
  handle: ScaleHandle,
  pointer: Point,
  opts: { alt: boolean; shift: boolean; aspect: number },
): TransformBox {
  const h = UNIT[handle];
  if (opts.alt) {
    const local = worldToLocal(start, pointer);
    const sized = opts.shift
      ? lockAspectCenter(h, local, start, opts.aspect)
      : {
          width: h.x !== 0 ? local.x / h.x : start.width,
          height: h.y !== 0 ? local.y / h.y : start.height,
        };
    return { ...start, ...clampSize(sized.width, sized.height, opts.shift ? opts.aspect : 1) };
  }

  const a = { x: -h.x, y: -h.y };
  const anchor = localToWorld(start, a.x * start.width, a.y * start.height);
  const v = unrotate(pointer.x - anchor.x, pointer.y - anchor.y, start.rotation);
  const spanX = h.x - a.x;
  const spanY = h.y - a.y;
  let width = spanX !== 0 ? v.x / spanX : start.width;
  let height = spanY !== 0 ? v.y / spanY : start.height;
  if (opts.shift) {
    const locked = lockAspectAnchor(spanX, spanY, v, start, opts.aspect, width, height);
    width = locked.width;
    height = locked.height;
  }
  ({ width, height } = clampSize(width, height, opts.shift ? opts.aspect : 1));
  const offset = rotateVec(a.x * width, a.y * height, start.rotation);
  return { ...start, width, height, cx: anchor.x - offset.x, cy: anchor.y - offset.y };
}

/** 仅平移、无缩放/旋转/翻转时返回整数偏移，否则 null。 */
export function integerTranslation(box: TransformBox, src: Rect): Point | null {
  if (Math.abs(box.rotation) > 1e-8) return null;
  if (box.width < 0 || box.height < 0) return null;
  if (Math.abs(box.width - src.width) > 1e-4) return null;
  if (Math.abs(box.height - src.height) > 1e-4) return null;
  const dx = box.cx - (src.x + src.width / 2);
  const dy = box.cy - (src.y + src.height / 2);
  const ix = Math.round(dx);
  const iy = Math.round(dy);
  if (Math.abs(dx - ix) > 1e-4 || Math.abs(dy - iy) > 1e-4) return null;
  return { x: ix, y: iy };
}

function lockAspectCenter(
  h: Point,
  local: Point,
  start: TransformBox,
  aspect: number,
): { width: number; height: number } {
  if (h.x !== 0 && h.y !== 0) {
    const sx = local.x >= 0 ? 1 : -1;
    const sy = local.y >= 0 ? 1 : -1;
    const diagX = sx * aspect;
    const diagY = sy;
    const t = (local.x * diagX + local.y * diagY) / (diagX * diagX + diagY * diagY);
    return { width: (t * diagX) / h.x, height: (t * diagY) / h.y };
  }
  if (h.x !== 0) {
    const width = local.x / h.x;
    return { width, height: (width / aspect) * Math.sign(start.height / start.width) };
  }
  const height = local.y / h.y;
  return { width: height * aspect * Math.sign(start.width / start.height), height };
}

function lockAspectAnchor(
  spanX: number,
  spanY: number,
  v: Point,
  start: TransformBox,
  aspect: number,
  width: number,
  height: number,
): { width: number; height: number } {
  if (spanX !== 0 && spanY !== 0) {
    const sx = v.x >= 0 ? 1 : -1;
    const sy = v.y >= 0 ? 1 : -1;
    const diagX = sx * aspect;
    const diagY = sy;
    const t = (v.x * diagX + v.y * diagY) / (diagX * diagX + diagY * diagY);
    return { width: t * diagX, height: t * diagY };
  }
  if (spanX !== 0)
    return { width, height: (width / aspect) * Math.sign(start.height / start.width) };
  return { width: height * aspect * Math.sign(start.width / start.height), height };
}

function clampSize(width: number, height: number, aspect: number) {
  return {
    width: Math.max(1, aspect, Math.abs(width)) * (width < 0 ? -1 : 1),
    height: Math.max(1, 1 / aspect, Math.abs(height)) * (height < 0 ? -1 : 1),
  };
}

function rotateVec(x: number, y: number, rot: number): Point {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

function unrotate(x: number, y: number, rot: number): Point {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return { x: x * cos + y * sin, y: -x * sin + y * cos };
}
