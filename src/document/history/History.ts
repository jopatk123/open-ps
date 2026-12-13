import type { Document } from '../Document';
import type { Command } from './Command';

/** PRODUCT §8.4：默认约 512MB，按估算占用淘汰最旧步骤。 */
export const DEFAULT_HISTORY_BUDGET = 512 * 1024 * 1024;

interface HistoryEntry {
  command: Command;
  before: number;
  after: number;
  contentBefore: number;
  contentAfter: number;
}

export class History {
  readonly #budgetBytes: number;
  readonly #undo: HistoryEntry[] = [];
  readonly #redo: HistoryEntry[] = [];
  #nextRevision = 1;
  #revision = 0;
  #contentRevision = 0;
  #cleanContentRevision: number | null = 0;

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
    return this.#undo.at(-1)?.command.label;
  }

  get redoLabel(): string | undefined {
    return this.#redo.at(-1)?.command.label;
  }

  get dirty(): boolean {
    return this.#contentRevision !== this.#cleanContentRevision;
  }

  get revision(): number {
    return this.#revision;
  }

  /** 像素/结构类命令的修订，选区变化不计入未导出修改。 */
  get contentRevision(): number {
    return this.#contentRevision;
  }

  get undoCommand(): Command | undefined {
    return this.#undo.at(-1)?.command;
  }

  get redoCommand(): Command | undefined {
    return this.#redo.at(-1)?.command;
  }

  get timeline() {
    const entries = [...this.#undo, ...this.#redo.slice().reverse()];
    return {
      cursor: this.#undo.length,
      labels: [
        entries[0]?.before ? '最早可恢复状态' : '初始状态',
        ...entries.map((e) => e.command.label),
      ],
    };
  }
  get undoCount(): number {
    return this.#undo.length;
  }

  get usedBytes(): number {
    return bytesOf(this.#undo) + bytesOf(this.#redo);
  }

  markClean(revision = this.#contentRevision): void {
    this.#cleanContentRevision = revision;
  }

  /** 恢复草稿等外部载入：内容已存在但尚未保存。 */
  markUnsaved(): void {
    this.#cleanContentRevision = null;
  }

  execute(doc: Document, cmd: Command): void {
    cmd.apply(doc);
    this.push(cmd);
  }

  commit(cmd: Command): void {
    this.push(cmd);
  }

  undo(doc: Document): void {
    const entry = this.#undo.at(-1);
    if (!entry) return;
    entry.command.revert(doc);
    this.#undo.pop();
    this.#redo.push(entry);
    this.#revision = entry.before;
    this.#contentRevision = entry.contentBefore;
  }

  redo(doc: Document): void {
    const entry = this.#redo.at(-1);
    if (!entry) return;
    entry.command.apply(doc);
    this.#redo.pop();
    this.#undo.push(entry);
    this.#revision = entry.after;
    this.#contentRevision = entry.contentAfter;
  }

  clear(): void {
    this.#undo.length = 0;
    this.#redo.length = 0;
    this.markClean();
  }

  private push(cmd: Command): void {
    const after = this.#nextRevision++;
    const contentAfter = cmd.affects === 'selection' ? this.#contentRevision : after;
    this.#undo.push({
      command: cmd,
      before: this.#revision,
      after,
      contentBefore: this.#contentRevision,
      contentAfter,
    });
    this.#redo.length = 0;
    this.#revision = after;
    this.#contentRevision = contentAfter;
    this.evict();
  }

  private evict(): void {
    while (this.usedBytes > this.#budgetBytes && this.#undo.length > 0) {
      this.#undo.shift();
    }
  }
}

function bytesOf(entries: readonly HistoryEntry[]): number {
  return entries.reduce((n, entry) => n + entry.command.byteSize, 0);
}
