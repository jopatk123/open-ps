import type { Document } from '../Document';
import type { Command } from './Command';

/** PRODUCT §8.4：默认约 512MB，按估算占用淘汰最旧步骤。 */
export const DEFAULT_HISTORY_BUDGET = 512 * 1024 * 1024;

export class History {
  readonly #budgetBytes: number;
  readonly #undo: Command[] = [];
  readonly #redo: Command[] = [];
  #epoch = 0;
  #cleanEpoch = 0;

  constructor(opts: { budgetBytes?: number } = {}) {
    this.#budgetBytes = opts.budgetBytes ?? DEFAULT_HISTORY_BUDGET;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  get undoLabel(): string | undefined {
    return this.#undo.at(-1)?.label;
  }

  get redoLabel(): string | undefined {
    return this.#redo.at(-1)?.label;
  }

  get dirty(): boolean {
    return this.#epoch !== this.#cleanEpoch;
  }

  get undoCount(): number {
    return this.#undo.length;
  }

  get usedBytes(): number {
    return bytesOf(this.#undo) + bytesOf(this.#redo);
  }

  markClean(): void {
    this.#cleanEpoch = this.#epoch;
  }

  execute(doc: Document, cmd: Command): void {
    cmd.apply(doc);
    this.push(cmd);
  }

  commit(cmd: Command): void {
    this.push(cmd);
  }

  undo(doc: Document): void {
    const cmd = this.#undo.pop();
    if (!cmd) return;
    cmd.revert(doc);
    this.#redo.push(cmd);
    this.#epoch -= 1;
  }

  redo(doc: Document): void {
    const cmd = this.#redo.pop();
    if (!cmd) return;
    cmd.apply(doc);
    this.#undo.push(cmd);
    this.#epoch += 1;
  }

  clear(): void {
    this.#undo.length = 0;
    this.#redo.length = 0;
    this.#epoch = 0;
    this.#cleanEpoch = 0;
  }

  private push(cmd: Command): void {
    this.#undo.push(cmd);
    this.#redo.length = 0;
    this.#epoch += 1;
    this.evict();
  }

  private evict(): void {
    while (this.usedBytes > this.#budgetBytes && this.#undo.length > 0) {
      this.#undo.shift();
    }
  }
}

function bytesOf(cmds: readonly Command[]): number {
  return cmds.reduce((n, c) => n + c.byteSize, 0);
}
