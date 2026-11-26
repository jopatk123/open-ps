import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import type { Layer } from '../../Layer';
import { surfaceByteSize } from '../../surface';
import type { Command } from '../Command';

export class RemoveLayerCommand implements Command {
  readonly label: string;
  #layer: Layer | undefined;
  readonly #layerId: LayerId;
  #index = 0;
  #prevActiveId: LayerId = '';
  readonly #nextActiveId: LayerId;

  constructor(opts: { layerId: LayerId; nextActiveId: LayerId; label: string }) {
    this.#layerId = opts.layerId;
    this.#nextActiveId = opts.nextActiveId;
    this.label = opts.label;
  }

  get byteSize(): number {
    const layer = this.#layer;
    return 256 + (layer ? surfaceByteSize(layer.surface) + (layer.mask?.byteLength ?? 0) : 0);
  }

  apply(doc: Document): void {
    const index = doc.layerIndex(this.#layerId);
    const layer = doc.extractLayer(index);
    this.#index = index;
    this.#layer = layer;
    this.#prevActiveId = doc.activeLayerId;
    if (this.#prevActiveId === this.#layerId) doc.setActiveLayer(this.#nextActiveId);
  }

  revert(doc: Document): void {
    if (!this.#layer) return;
    doc.insertLayer(this.#layer, this.#index);
    doc.setActiveLayer(this.#prevActiveId);
  }
}
