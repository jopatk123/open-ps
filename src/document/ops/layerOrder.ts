import type { LayerId } from '../../lib/id';

export function sameLayerOrder(a: readonly LayerId[], b: readonly LayerId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export function nearestLayerId(
  stackIds: readonly LayerId[],
  remaining: readonly LayerId[],
  fromId: LayerId,
): LayerId | undefined {
  if (remaining.length === 0) return undefined;
  const from = stackIds.indexOf(fromId);
  let best = remaining[0]!;
  let bestDist = Infinity;
  for (const id of remaining) {
    const index = stackIds.indexOf(id);
    const dist = Math.abs(index - from);
    if (dist < bestDist || (dist === bestDist && index < stackIds.indexOf(best))) {
      best = id;
      bestDist = dist;
    }
  }
  return best;
}

/** 面板显示顺序自上而下；`displayInsertAt` 为插入到该显示行之前（= 行数时为最底部）。 */
export function insertSelectedAtDisplayIndex(
  stackIds: readonly LayerId[],
  selectedIds: readonly LayerId[],
  displayInsertAt: number,
): LayerId[] {
  const selected = new Set(selectedIds);
  const display = [...stackIds].reverse();
  const moving = display.filter((id) => selected.has(id));
  const rest = display.filter((id) => !selected.has(id));
  if (moving.length === 0) return [...stackIds];
  const limit = Math.max(0, Math.min(displayInsertAt, display.length));
  let dest = 0;
  for (let i = 0; i < limit; i++) {
    if (!selected.has(display[i]!)) dest += 1;
  }
  rest.splice(dest, 0, ...moving);
  return rest.reverse();
}

export function moveSelectedToEdge(
  stackIds: readonly LayerId[],
  selectedIds: readonly LayerId[],
  edge: 'front' | 'back',
): LayerId[] {
  const selected = new Set(selectedIds);
  const moving = stackIds.filter((id) => selected.has(id));
  const rest = stackIds.filter((id) => !selected.has(id));
  if (moving.length === 0) return [...stackIds];
  return edge === 'front' ? [...rest, ...moving] : [...moving, ...rest];
}

export function rangeLayerIds(
  stackIds: readonly LayerId[],
  anchorId: LayerId,
  targetId: LayerId,
): LayerId[] {
  const a = stackIds.indexOf(anchorId);
  const b = stackIds.indexOf(targetId);
  if (b < 0) return a < 0 ? [] : [anchorId];
  if (a < 0) return [targetId];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return stackIds.slice(lo, hi + 1);
}
