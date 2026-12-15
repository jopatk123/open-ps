export type Knot = [number, number];
export type Levels = [number, number, number, number, number];
export const channels = ['RGB', '红', '绿', '蓝'] as const;

// PCHIP 的内部导数用相邻斜率的加权调和平均，极值处切线水平。
export function curveTable(points: Knot[]) {
  const dx = points.slice(1).map(([x], i) => x - points[i]![0]);
  const slopes = dx.map((h, i) => (points[i + 1]![1] - points[i]![1]) / h);
  function endpoint(i: number, j: number) {
    const s = slopes[i]!,
      t = slopes[j]!;
    const m = s + ((s - t) * dx[i]!) / (dx[i]! + dx[j]!);
    return m * s <= 0 ? 0 : Math.sign(s) * Math.min(Math.abs(m), 3 * Math.abs(s));
  }
  const tangent = points.map((_, i) => {
    if (slopes.length === 1) return slopes[0]!;
    if (i === 0) return endpoint(0, 1);
    if (i === slopes.length) return endpoint(i - 1, i - 2);
    const left = slopes[i - 1]!,
      right = slopes[i]!;
    if (left * right <= 0) return 0;
    const a = 2 * dx[i]! + dx[i - 1]!,
      b = dx[i]! + 2 * dx[i - 1]!;
    return (a + b) / (a / left + b / right);
  });
  let i = 0;
  return Uint8ClampedArray.from({ length: 256 }, (_, x) => {
    while (i < slopes.length - 1 && x > points[i + 1]![0]) i++;
    const h = dx[i]!,
      u = (x - points[i]![0]) / h,
      v = 1 - u;
    return (
      points[i]![1] * v * v * (1 + 2 * u) +
      points[i + 1]![1] * u * u * (1 + 2 * v) +
      h * u * v * (v * tangent[i]! - u * tangent[i + 1]!)
    );
  });
}

export function levelsTable([lo, gamma, hi, black, white]: Levels) {
  return Uint8ClampedArray.from({ length: 256 }, (_, x) => {
    const f = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
    return black + (white - black) * Math.pow(f, 1 / gamma);
  });
}
