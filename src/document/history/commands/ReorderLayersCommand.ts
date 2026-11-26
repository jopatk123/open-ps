import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import { sameLayerOrder } from '../../ops/layerOrder';
import type { Command } from '../Command';

export class ReorderLayersCommand implements Command {
  readonly label: string;
  readonly #before: readonly LayerId[];
  readonly #after: readonly LayerId[];

  constructor(opts: { before: readonly LayerId[]; after: readonly LayerId[]; label: string }) {
    this.#before = [...opts.before];
    this.#after = [...opts.after];
    this.label = opts.label;
  }

  get byteSize(): number {
    return 64 + this.#before.length * 8;
  }

  apply(doc: Document): void {
    doc.setLayerOrder(this.#after);
  }

  revert(doc: Document): void {
    doc.setLayerOrder(this.#before);
  }
}

export function shouldReorderLayers(
  before: readonly LayerId[],
  after: readonly LayerId[],
): boolean {
  return before.length === after.length && !sameLayerOrder(before, after);
}
