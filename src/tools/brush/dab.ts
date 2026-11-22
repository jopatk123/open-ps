/** 圆形笔尖在像素中心相对笔尖中心的覆盖度（0..1）。hardness 为 0..1。 */
export function dabCoverage(dx: number, dy: number, radius: number, hardness: number): number {
  if (radius <= 0) return 0;
  const dist = Math.hypot(dx, dy);
  if (dist >= radius) return 0;
  const inner = radius * Math.max(0, Math.min(1, hardness));
  if (dist <= inner || radius - inner < 1e-6) return 1;
  const t = (dist - inner) / (radius - inner);
  return 1 - t * t * (3 - 2 * t);
}

export function brushRadius(sizePx: number): number {
  return Math.max(0.5, sizePx / 2);
}

/** 盖印间距：直径的 25%，至少 0.5px，避免断点与空转。 */
export function brushSpacing(sizePx: number): number {
  return Math.max(0.5, sizePx * 0.25);
}
