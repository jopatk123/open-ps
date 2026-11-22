/** 锚点：0 左/上，1 中，2 右/下。返回旧画布原点在新坐标系中的位置。 */
export type Anchor = 0 | 1 | 2;

export function originShift(oldSize: number, newSize: number, anchor: Anchor): number {
  const d = newSize - oldSize;
  if (anchor === 0) return 0;
  if (anchor === 2) return d;
  return Math.floor(d / 2);
}
