import { layerRect } from '../../ops/floatPixels';
import { cloneMask } from '../../ops/layerMask';
import type { LayerId } from '../../../lib/id';
import type { Rect } from '../../../lib/geometry';
import type { Document } from '../../Document';
import type { Layer } from '../../Layer';
import type { Command, CommandAffects } from '../Command';

export class SetLayerMaskCommand implements Command {
  readonly label: string;
  readonly affects: CommandAffects = 'pixels';
  readonly pixelDirty: { layerId: LayerId; rect: Rect };
  readonly #before: Uint8Array | undefined;
  readonly #after: Uint8Array | undefined;

  constructor(opts: {
    layerId: LayerId;
    rect: Rect;
    before: Uint8Array | undefined;
    after: Uint8Array | undefined;
    label: string;
  }) {
    this.pixelDirty = { layerId: opts.layerId, rect: { ...opts.rect } };
    this.#before = cloneMask(opts.before);
    this.#after = cloneMask(opts.after);
    this.label = opts.label;
  }

  get byteSize(): number {
    return 64 + (this.#before?.byteLength ?? 0) + (this.#after?.byteLength ?? 0);
  }

  apply(doc: Document): void {
    this.#write(doc, this.#after);
  }

  revert(doc: Document): void {
    this.#write(doc, this.#before);
  }

  #write(doc: Document, mask: Uint8Array | undefined): void {
    const layer = doc.layerById(this.pixelDirty.layerId);
    if (!layer) return;
    if (mask) layer.mask = new Uint8Array(mask);
    else delete layer.mask;
  }
}

export function replaceLayerMaskCommand(
  layer: Layer,
  after: Uint8Array | undefined,
  label: string,
): SetLayerMaskCommand {
  return new SetLayerMaskCommand({
    layerId: layer.id,
    rect: layerRect(layer),
    before: layer.mask,
    after,
    label,
  });
}
