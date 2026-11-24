import { Selection } from '../document/Selection';

/**
 * 选区扩展/缩小（曼哈顿距离）。主线程实现；Step 11 可迁入 Worker。
 */
export function morphSelection(
  selection: Selection,
  op: 'expand' | 'contract',
  px: number,
): Selection {
  const r = Math.max(0, Math.round(px));
  if (!Number.isFinite(r) || r === 0 || !selection.hasVisibleOutline()) return selection;
  const dist = manhattanDistance(selection, op === 'expand');
  const { width: w, height: h } = selection;
  const out = new Uint8Array(w * h);
  if (op === 'expand') {
    for (let i = 0; i < out.length; i++) out[i] = dist[i]! <= r ? 255 : 0;
  } else {
    for (let i = 0; i < out.length; i++) out[i] = dist[i]! > r ? 255 : 0;
  }
  return Selection.fromMask(w, h, out);
}

/** 到目标像素的曼哈顿距离。缩小时，文档外也视为未选中区域。选中阈值为 ≥128。 */
function manhattanDistance(selection: Selection, expand: boolean): Int32Array {
  const { width: w, height: h, mask } = selection;
  const inf = w + h + 1;
  const dist = new Int32Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    const selected = (mask[i] ?? 0) >= 128;
    if (expand ? selected : !selected) {
      dist[i] = 0;
    } else if (!expand) {
      const x = i % w;
      const y = Math.floor(i / w);
      dist[i] = Math.min(x + 1, w - x, y + 1, h - y);
    } else {
      dist[i] = inf;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = dist[i]!;
      if (x > 0) d = Math.min(d, dist[i - 1]! + 1);
      if (y > 0) d = Math.min(d, dist[i - w]! + 1);
      dist[i] = d;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = dist[i]!;
      if (x + 1 < w) d = Math.min(d, dist[i + 1]! + 1);
      if (y + 1 < h) d = Math.min(d, dist[i + w]! + 1);
      dist[i] = d;
    }
  }
  return dist;
}
