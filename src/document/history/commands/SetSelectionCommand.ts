import type { Document } from '../../Document';
import type { Selection } from '../../Selection';
import type { Command, CommandAffects } from '../Command';

export class SetSelectionCommand implements Command {
  readonly label: string;
  readonly affects: CommandAffects = 'selection';
  readonly #before: Selection | null;
  readonly #after: Selection | null;

  constructor(opts: { before: Selection | null; after: Selection | null; label: string }) {
    this.#before = opts.before;
    this.#after = opts.after;
    this.label = opts.label;
  }

  get byteSize(): number {
    return 64 + (this.#before?.mask.byteLength ?? 0) + (this.#after?.mask.byteLength ?? 0);
  }

  apply(doc: Document): void {
    doc.setSelection(this.#after);
  }

  revert(doc: Document): void {
    doc.setSelection(this.#before);
  }
}
