import type { Document } from '../../Document';
import { snapshotGroups, type LayerGroup } from '../../LayerGroup';
import type { Command } from '../Command';

export class SetGroupsCommand implements Command {
  readonly label: string;
  readonly #before: LayerGroup[];
  readonly #after: LayerGroup[];
  readonly #nextGroupDelta: number;

  constructor(opts: {
    before: readonly LayerGroup[];
    after: readonly LayerGroup[];
    label: string;
    nextGroupDelta?: number;
  }) {
    this.#before = snapshotGroups(opts.before);
    this.#after = snapshotGroups(opts.after);
    this.#nextGroupDelta = opts.nextGroupDelta ?? 0;
    this.label = opts.label;
  }

  get byteSize(): number {
    return (
      64 +
      [...this.#before, ...this.#after].reduce(
        (size, group) => size + 48 + group.memberIds.length * 8,
        0,
      )
    );
  }

  apply(doc: Document): void {
    doc.setGroups(this.#after);
    doc.nextGroupNumber += this.#nextGroupDelta;
  }

  revert(doc: Document): void {
    doc.setGroups(this.#before);
    doc.nextGroupNumber -= this.#nextGroupDelta;
  }
}
