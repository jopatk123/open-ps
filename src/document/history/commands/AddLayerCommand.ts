import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import type { Layer } from '../../Layer';
import { surfaceByteSize } from '../../surface';
import type { Command } from '../Command';

export class AddLayerCommand implements Command {
  readonly label: string;
  readonly #layer: Layer;
  readonly #index: number;
  readonly #prevActiveId: LayerId;
  readonly #numberDelta: number;

  constructor(opts: {
    layer: Layer;
    index: number;
    prevActiveId: LayerId;
    numberDelta: number;
    label: string;
  }) {
    this.#layer = opts.layer;
    this.#index = opts.index;
    this.#prevActiveId = opts.prevActiveId;
    this.#numberDelta = opts.numberDelta;
    this.label = opts.label;
  }

  get byteSize(): number {
    return 256 + surfaceByteSize(this.#layer.surface) + (this.#layer.mask?.byteLength ?? 0);
  }

  apply(doc: Document): void {
    doc.insertLayer(this.#layer, this.#index);
    doc.setActiveLayer(this.#layer.id);
    doc.nextLayerNumber += this.#numberDelta;
  }

  revert(doc: Document): void {
    doc.extractLayer(this.#index);
    doc.setActiveLayer(this.#prevActiveId);
    doc.nextLayerNumber -= this.#numberDelta;
  }
}
