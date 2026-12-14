/** 圆形笔尖在像素中心相对笔尖中心的覆盖度（0..1）。hardness 为 0..1。 */
export function dabCoverage(dx: number, dy: number, radius: number, hardness: number): number {
  if (radius <= 0) return 0;
  const distSquared = dx * dx + dy * dy;
  if (distSquared >= radius * radius) return 0;
  const inner = radius * Math.max(0, Math.min(1, hardness));
  if (distSquared <= inner * inner || radius - inner < 1e-6) return 1;
  const t = (Math.sqrt(distSquared) - inner) / (radius - inner);
  return 1 - t * t * (3 - 2 * t);
}

export function brushRadius(sizePx: number): number {
  return Math.max(0.5, sizePx / 2);
}

export function brushSpacing(sizePx: number, percent = 12): number {
  return Math.max(0.5, Math.min(64, (sizePx * percent) / 100));
}

// 小笔尖按像素面积积分，较大的硬笔仅在轮廓一像素内过渡。
export function pixelCoverage(dx: number, dy: number, r: number, h: number) {
  if (r <= 3) {
    let sum = 0;
    for (let y = -0.375; y < 0.5; y += 0.25)
      for (let x = -0.375; x < 0.5; x += 0.25) sum += dabCoverage(dx + x, dy + y, r, h);
    return sum / 16;
  }
  if (h >= 1) return Math.max(0, Math.min(1, r + 0.5 - Math.sqrt(dx * dx + dy * dy)));
  return dabCoverage(dx, dy, r, h);
}
