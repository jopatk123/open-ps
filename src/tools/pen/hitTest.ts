import type { Point } from '../../lib/geometry';
import type { WorkPath } from '../../document/workPath';
import { flattenSegment, project } from './bezier';

export type Hit =
  | { kind: 'anchor' | 'inHandle' | 'outHandle' | 'close'; index: number }
  | { kind: 'segment'; index: number; t: number };

export function hitTest(path: WorkPath, p: Point, zoom: number, selected: number): Hit | null {
  const { anchors, closed } = path;
  const near = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y) * zoom;
  const active = anchors[selected];
  if (active) {
    for (const kind of ['inHandle', 'outHandle'] as const) {
      const h = active[kind];
      if (h && near(h) <= 5 && near(h) < near(active.point)) return { kind, index: selected };
    }
  }
  let best = Infinity,
    hit: Hit | null = null;
  for (const [index, a] of anchors.entries()) {
    const close = index === 0 && !closed && anchors.length >= 3;
    const distance = near(a.point);
    if (distance < best && distance <= (close ? 8 : 5)) {
      best = distance;
      hit = { kind: close ? 'close' : 'anchor', index };
    }
  }
  if (hit) return hit;
  best = 4 / zoom;
  for (let i = 0; i < anchors.length - (closed ? 0 : 1); i++) {
    const a = anchors[i]!,
      b = anchors[(i + 1) % anchors.length]!;
    let last = a.point,
      start = 0;
    flattenSegment(a, b, 0.35 / zoom, (q, end) => {
      const { distance, t } = project(p, last, q);
      if (distance < best) {
        best = distance;
        hit = { kind: 'segment', index: i, t: start + (end - start) * t };
      }
      last = q;
      start = end;
    });
  }
  return hit;
}
