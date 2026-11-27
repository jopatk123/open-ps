import type { RGBA } from '../lib/color';
import { validateDocumentSize } from '../lib/limits';
import { Document } from './Document';
import { Layer } from './Layer';
import type { Surface } from './surface';

export {
  MAX_PIXELS,
  MAX_SIDE,
  validateDocumentSize,
  type CreateDocumentError,
} from '../lib/limits';

export function createDocument(opts: {
  name: string;
  width: number;
  height: number;
  resolution?: number;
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
    resolution: opts.resolution,
    layers: [base],
    activeLayerId: base.id,
    nextLayerNumber: opts.nextLayerNumber,
    budgetBytes: opts.budgetBytes,
  });
}
