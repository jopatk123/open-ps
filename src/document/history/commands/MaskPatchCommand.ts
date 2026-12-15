import type { Rect } from '../../../lib/geometry';
import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import type { Command, CommandAffects } from '../Command';

export class MaskPatchCommand implements Command {
  readonly label: string;
  readonly affects: CommandAffects = 'pixels';
  readonly pixelDirty: { layerId: LayerId; rect: Rect };
  readonly #before: Uint8Array;
  readonly #after: Uint8Array;
  #createdMask = false;

  constructor(opts: {
    layerId: LayerId;
    rect: Rect;
    before: Uint8Array;
    after: Uint8Array;
    label: string;
  }) {
    this.pixelDirty = { layerId: opts.layerId, rect: { ...opts.rect } };
    this.#before = new Uint8Array(opts.before);
    this.#after = new Uint8Array(opts.after);
    this.label = opts.label;
  }

  get byteSize(): number {
    return 64 + this.#before.byteLength + this.#after.byteLength;
  }

  apply(doc: Document): void {
    const layer = doc.layerById(this.pixelDirty.layerId);
    this.#createdMask = !!layer?.adjustment && !layer.mask;
    if (layer && this.#createdMask)
      layer.mask = new Uint8Array(layer.surface.width * layer.surface.height).fill(255);
    this.#write(doc, this.#after);
  }

  revert(doc: Document): void {
    if (this.#createdMask) {
      const layer = doc.layerById(this.pixelDirty.layerId);
      if (layer) delete layer.mask;
    } else this.#write(doc, this.#before);
  }

  #write(doc: Document, patch: Uint8Array): void {
    const layer = doc.layerById(this.pixelDirty.layerId);
    if (!layer?.mask) return;
    const { x, y, width, height } = this.pixelDirty.rect;
    const w = layer.surface.width;
    const localX = x - layer.x;
    const localY = y - layer.y;
    for (let row = 0; row < height; row++) {
      const dest = (localY + row) * w + localX;
      const src = row * width;
      layer.mask.set(patch.subarray(src, src + width), dest);
    }
  }
}
