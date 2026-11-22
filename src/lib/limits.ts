/** 文档单边与总像素上限（PRODUCT §8.4）。 */
export const MAX_SIDE = 8192;
export const MAX_PIXELS = 64_000_000;

export type CreateDocumentError = 'invalid-size' | 'too-many-pixels';

export function validateDocumentSize(width: number, height: number): CreateDocumentError | null {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return 'invalid-size';
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE) return 'invalid-size';
  if (w * h > MAX_PIXELS) return 'too-many-pixels';
  return null;
}
