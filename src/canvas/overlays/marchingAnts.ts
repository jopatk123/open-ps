import type { Selection } from '../../document/Selection';
import type { Point } from '../../lib/geometry';
import type { Viewport } from '../Viewport';

const cache = new WeakMap<Selection, Float32Array[]>();

const DIR_RIGHT = 0;
const DIR_DOWN = 1;
const DIR_LEFT = 2;
const DIR_UP = 3;

/** 闭合轮廓环，每环为 [x0,y0,x1,y1,...]（不重复闭合点）。 */
export function selectionOutline(sel: Selection): Float32Array[] {
  const hit = cache.get(sel);
  if (hit) return hit;
  const rings = sel.isEmpty() ? [] : traceContours(sel);
  cache.set(sel, rings);
  return rings;
}

export function drawMarchingAnts(
  ctx: CanvasRenderingContext2D,
  sel: Selection,
  viewport: Viewport,
  dashOffset: number,
  offset?: Point,
): void {
  if (sel.isEmpty()) return;
  const rings = selectionOutline(sel);
  if (rings.length === 0) return;
  ctx.save();
  ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  ctx.translate(viewport.panX, viewport.panY);
  ctx.scale(viewport.zoom, viewport.zoom);
  if (offset) {
    ctx.beginPath();
    ctx.rect(0, 0, viewport.docWidth, viewport.docHeight);
    ctx.clip();
    ctx.translate(offset.x, offset.y);
  }
  const z = viewport.zoom;
  ctx.lineWidth = 1 / z;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.setLineDash([4 / z, 4 / z]);
  const whiteDash = dashOffset / z;
  const blackDash = (dashOffset + 4) / z;
  for (const ring of rings) strokeRing(ctx, ring, whiteDash, blackDash);
  ctx.restore();
}

function strokeRing(
  ctx: CanvasRenderingContext2D,
  ring: Float32Array,
  whiteDash: number,
  blackDash: number,
): void {
  if (ring.length < 6) return;
  ctx.beginPath();
  ctx.moveTo(ring[0]!, ring[1]!);
  for (let i = 2; i < ring.length; i += 2) ctx.lineTo(ring[i]!, ring[i + 1]!);
  ctx.closePath();
  ctx.strokeStyle = '#ffffff';
  ctx.lineDashOffset = whiteDash;
  ctx.stroke();
  ctx.strokeStyle = '#000000';
  ctx.lineDashOffset = blackDash;
  ctx.stroke();
}

/**
 * 沿像素边追踪闭合轮廓，使蚂蚁线虚线相位沿整圈连续推进。
 * 选区在行进方向右侧（外轮廓顺时针，孔洞逆时针）。
 */
function traceContours(sel: Selection): Float32Array[] {
  const stride = sel.width + 1;
  const outgoing = new Map<number, number[]>();
  const { x: x0, y: y0, width: bw, height: bh } = sel.bounds;
  const x1 = x0 + bw;
  const y1 = y0 + bh;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!sel.outlineAt(x, y)) continue;
      if (!sel.outlineAt(x, y - 1)) addEdge(outgoing, pack(x, y, stride), pack(x + 1, y, stride));
      if (!sel.outlineAt(x + 1, y))
        addEdge(outgoing, pack(x + 1, y, stride), pack(x + 1, y + 1, stride));
      if (!sel.outlineAt(x, y + 1))
        addEdge(outgoing, pack(x + 1, y + 1, stride), pack(x, y + 1, stride));
      if (!sel.outlineAt(x - 1, y)) addEdge(outgoing, pack(x, y + 1, stride), pack(x, y, stride));
    }
  }
  const rings: Float32Array[] = [];
  while (outgoing.size) {
    const start = outgoing.keys().next().value;
    if (start === undefined) break;
    const ring = walkRing(outgoing, start, stride);
    if (ring && ring.length >= 6) rings.push(ring);
  }
  return rings;
}

function walkRing(
  outgoing: Map<number, number[]>,
  start: number,
  stride: number,
): Float32Array | null {
  const xs: number[] = [];
  const ys: number[] = [];
  let at = start;
  let prev = -1;
  for (;;) {
    const next = takeOutgoing(outgoing, at, prev, stride);
    if (next === null) return null;
    xs.push(unpackX(at, stride));
    ys.push(unpackY(at, stride));
    prev = at;
    at = next;
    if (at === start) break;
    if (xs.length > 1_000_000) return null;
  }
  return simplifyClosed(xs, ys);
}

function takeOutgoing(
  outgoing: Map<number, number[]>,
  from: number,
  incoming: number,
  stride: number,
): number | null {
  const dests = outgoing.get(from);
  if (!dests?.length) return null;
  let idx = 0;
  if (incoming >= 0 && dests.length > 1) {
    const inDir = edgeDir(incoming, from, stride);
    let best = 4;
    for (let i = 0; i < dests.length; i++) {
      const turn = (edgeDir(from, dests[i]!, stride) - inDir + 4) % 4;
      const rank = turn === 1 ? 0 : turn === 0 ? 1 : turn === 3 ? 2 : 3;
      if (rank < best) {
        best = rank;
        idx = i;
      }
    }
  }
  const to = dests[idx]!;
  dests.splice(idx, 1);
  if (dests.length === 0) outgoing.delete(from);
  return to;
}

function simplifyClosed(xs: number[], ys: number[]): Float32Array {
  const n = xs.length;
  if (n < 3) return new Float32Array(0);
  const keepX: number[] = [];
  const keepY: number[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = xs[(i + n - 1) % n]!;
    const y0 = ys[(i + n - 1) % n]!;
    const x1 = xs[i]!;
    const y1 = ys[i]!;
    const x2 = xs[(i + 1) % n]!;
    const y2 = ys[(i + 1) % n]!;
    if (x1 === x0 && y1 === y0) continue;
    if ((x0 === x1 && x1 === x2) || (y0 === y1 && y1 === y2)) continue;
    keepX.push(x1);
    keepY.push(y1);
  }
  const out = new Float32Array(keepX.length * 2);
  for (let i = 0; i < keepX.length; i++) {
    out[i * 2] = keepX[i]!;
    out[i * 2 + 1] = keepY[i]!;
  }
  return out;
}

function addEdge(outgoing: Map<number, number[]>, from: number, to: number): void {
  const dests = outgoing.get(from);
  if (dests) dests.push(to);
  else outgoing.set(from, [to]);
}

function pack(x: number, y: number, stride: number): number {
  return x + y * stride;
}

function unpackX(id: number, stride: number): number {
  return id % stride;
}

function unpackY(id: number, stride: number): number {
  return (id / stride) | 0;
}

function edgeDir(from: number, to: number, stride: number): number {
  const dx = unpackX(to, stride) - unpackX(from, stride);
  const dy = unpackY(to, stride) - unpackY(from, stride);
  if (dx > 0) return DIR_RIGHT;
  if (dy > 0) return DIR_DOWN;
  if (dx < 0) return DIR_LEFT;
  return DIR_UP;
}
