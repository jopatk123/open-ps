import { Selection } from '../../document/Selection';
import type { WorkPath } from '../../document/workPath';
import { featherSelection } from '../../filters/feather';
import type { Point } from '../../lib/geometry';
import type { ToolContext } from '../Tool';
import { polygon } from './bezier';

export function pathSelection(path: WorkPath, ctx: ToolContext) {
  const { width, height } = ctx.doc;
  const { antiAlias, feather } = ctx.options.pen;
  const points = polygon(path);
  const raw = antiAlias
    ? Selection.fromMask(width, height, smoothMask(width, height, points))
    : Selection.fromPolygon(width, height, points);
  return featherSelection(raw, feather);
}

// 4×4 采样。扫描线仅遍历当前相交的边。每行累计覆盖率差分，无需分配放大画布。
function smoothMask(w: number, h: number, points: Point[]) {
  const mask = new Uint8Array(w * h);
  const delta = new Int32Array(w + 1);
  const edges = points
    .map((p, i) => {
      const q = points[(i + 1) % points.length]!;
      return p.y < q.y ? { low: p, high: q } : { low: q, high: p };
    })
    .filter(({ low, high }) => low.y !== high.y && high.y > 0 && low.y < h)
    .sort((a, b) => a.low.y - b.low.y);
  if (!edges.length) return mask;
  let active: typeof edges = [],
    next = 0;
  for (
    let y = Math.max(0, Math.floor(edges[0]!.low.y));
    y < h && (active.length || next < edges.length);
    y++
  ) {
    let left = w,
      right = 0;
    // 分数像素边界将差分按权重分到左右两格。
    function boundary(x: number, sign: number) {
      const units = Math.max(0, Math.min(w * 4, Math.ceil(x * 4 - 0.5)));
      const i = Math.floor(units / 4),
        fraction = units % 4;
      delta[i]! += sign * (4 - fraction);
      if (fraction) delta[i + 1]! += sign * fraction;
      left = Math.min(left, i);
      right = Math.max(right, Math.min(w, i + 1));
    }
    for (let j = 0; j < 4; j++) {
      const sy = y + (j + 0.5) / 4;
      while (next < edges.length && edges[next]!.low.y <= sy) active.push(edges[next++]!);
      active = active.filter((edge) => edge.high.y > sy);
      const xs = active
        .map(({ low, high }) => low.x + ((sy - low.y) * (high.x - low.x)) / (high.y - low.y))
        .sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        boundary(xs[k]!, 1);
        boundary(xs[k + 1]!, -1);
      }
    }
    let sum = 0;
    for (let x = left; x < right; x++) {
      sum += delta[x]!;
      mask[y * w + x] = Math.round((sum * 255) / 16);
    }
    delta.fill(0, left, right + 1);
  }
  return mask;
}
