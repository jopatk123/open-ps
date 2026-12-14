/** 黑白双描边保持深浅背景上的对比度，热点在桶口和吸管尖端。 */
function cursor(path: string, x: number, y: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${path}" stroke="white" stroke-width="3.8"/><path d="${path}" stroke="black" stroke-width="1.6"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, crosshair`;
}
export const bucketCursor = cursor(
  'M3 13L12 4L21 13L13 21Z M3 13H21 M12 10V5Q12 2 9 2Q6 2 6 5V10 M3 17V21 M1 19H5',
  3,
  19,
);
export const eyedropperCursor = cursor(
  'M3 23L5 18L15 8L18 11L8 21Z M13 6L20 13 M16 8L20 4Q24 2 23 6L18 11',
  3,
  23,
);
