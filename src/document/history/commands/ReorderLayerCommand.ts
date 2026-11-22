import type { Document } from '../../Document';
import type { Command } from '../Command';

export class ReorderLayerCommand implements Command {
  readonly label: string;
  readonly #from: number;
  readonly #to: number;

  constructor(opts: { from: number; to: number; label: string }) {
    this.#from = opts.from;
    this.#to = opts.to;
    this.label = opts.label;
  }

  get byteSize(): number {
    return 64;
  }

  apply(doc: Document): void {
    doc.moveLayer(this.#from, this.#to);
  }

  revert(doc: Document): void {
    doc.moveLayer(this.#to, this.#from);
  }
}
