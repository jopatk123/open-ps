import type { LayerId } from '../lib/id';
import type { Document } from './Document';

const targets = new WeakMap<Document, LayerId | null>();

export function maskEditLayerId(doc: Document): LayerId | null {
  const id = targets.get(doc) ?? null;
  if (!id) return null;
  if (doc.activeLayerId !== id || (!doc.activeLayer?.mask && !doc.activeLayer?.adjustment)) {
    targets.set(doc, null);
    return null;
  }
  return id;
}

export function isEditingMask(doc: Document): boolean {
  return maskEditLayerId(doc) !== null;
}

export function setMaskEditLayer(doc: Document, layerId: LayerId | null): void {
  if (
    !layerId ||
    doc.activeLayerId !== layerId ||
    (!doc.activeLayer?.mask && !doc.activeLayer?.adjustment)
  ) {
    targets.set(doc, null);
    return;
  }
  targets.set(doc, layerId);
}
