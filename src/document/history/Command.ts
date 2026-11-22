import type { Document } from '../Document';

export interface Command {
  readonly label: string;
  apply(doc: Document): void;
  revert(doc: Document): void;
  readonly byteSize: number;
}

/** 把多个命令合成一步撤销（例如将来的向下合并）。 */
export class CompositeCommand implements Command {
  readonly label: string;
  readonly #parts: readonly Command[];

  constructor(label: string, parts: readonly Command[]) {
    this.label = label;
    this.#parts = parts;
  }

  get byteSize(): number {
    return this.#parts.reduce((n, c) => n + c.byteSize, 0);
  }

  apply(doc: Document): void {
    for (const c of this.#parts) c.apply(doc);
  }

  revert(doc: Document): void {
    for (let i = this.#parts.length - 1; i >= 0; i--) this.#parts[i]!.revert(doc);
  }
}
