import type { RGBA } from '../lib/color';
import { MAX_PIXELS, MAX_SIDE } from '../lib/limits';
import { Document } from './Document';
import { Layer } from './Layer';
import type { Surface } from './surface';

export { MAX_PIXELS, MAX_SIDE };

export type CreateDocumentError = 'invalid-size' | 'too-many-pixels';

export function validateDocumentSize(width: number, height: number): CreateDocumentError | null {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return 'invalid-size';
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE) return 'invalid-size';
  if (w * h > MAX_PIXELS) return 'too-many-pixels';
  return null;
}

export function createDocument(opts: {
  name: string;
  width: number;
  height: number;
  baseLayerName: string;
  nextLayerNumber: number;
  fill?: RGBA;
  surface?: Surface;
  budgetBytes?: number;
}): Document {
  const width = Math.round(opts.width);
  const height = Math.round(opts.height);
  const err = validateDocumentSize(width, height);
  if (err) throw new Error(err);
  const base = new Layer({
    name: opts.baseLayerName,
    width,
    height,
    fill: opts.fill,
    surface: opts.surface,
  });
  return new Document({
    name: opts.name.trim() || opts.name,
    width,
    height,
    layers: [base],
    activeLayerId: base.id,
    nextLayerNumber: opts.nextLayerNumber,
    budgetBytes: opts.budgetBytes,
  });
}
