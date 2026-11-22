import { validateDocumentSize } from '../../lib/limits';

/** 锚点：0 左/上，1 中，2 右/下。返回旧画布原点在新坐标系中的位置。 */
export type Anchor = 0 | 1 | 2;

export function originShift(oldSize: number, newSize: number, anchor: Anchor): number {
  const d = newSize - oldSize;
  if (anchor === 0) return 0;
  if (anchor === 2) return d;
  return Math.floor(d / 2);
}

export class LayerSurfaceSizeError extends Error {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    super(`图层尺寸超出上限：${width} × ${height}`);
  }
}

export function assertLayerSurfaceSize(width: number, height: number): void {
  if (validateDocumentSize(width, height)) throw new LayerSurfaceSizeError(width, height);
}
