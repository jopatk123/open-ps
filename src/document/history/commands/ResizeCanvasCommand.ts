import type { Document } from '../../Document';
import type { Selection } from '../../Selection';
import type { Command, CommandAffects } from '../Command';

interface CanvasState {
  width: number;
  height: number;
  selection: Selection | null;
  /** 缺省表示不改分辨率。 */
  resolution?: number;
}

export class ResizeCanvasCommand implements Command {
  readonly label: string;
  readonly affects: CommandAffects = 'structure';
  readonly #beforeW: number;
  readonly #beforeH: number;
  readonly #afterW: number;
  readonly #afterH: number;
  readonly #beforeSel: Selection | null;
  readonly #afterSel: Selection | null;
  readonly #beforeRes: number | undefined;
  readonly #afterRes: number | undefined;

  constructor(opts: { before: CanvasState; after: CanvasState; label: string }) {
    this.#beforeW = opts.before.width;
    this.#beforeH = opts.before.height;
    this.#afterW = opts.after.width;
    this.#afterH = opts.after.height;
    this.#beforeSel = opts.before.selection;
    this.#afterSel = opts.after.selection?.isEmpty() ? null : opts.after.selection;
    this.#beforeRes = opts.before.resolution;
    this.#afterRes = opts.after.resolution;
    this.label = opts.label;
  }

  get byteSize(): number {
    return 64 + (this.#beforeSel?.mask.byteLength ?? 0) + (this.#afterSel?.mask.byteLength ?? 0);
  }

  get changesSelection(): boolean {
    return this.#beforeSel !== this.#afterSel;
  }

  apply(doc: Document): void {
    doc.setSize(this.#afterW, this.#afterH);
    doc.setSelection(this.#afterSel);
    if (this.#afterRes !== undefined) doc.setResolution(this.#afterRes);
  }

  revert(doc: Document): void {
    doc.setSize(this.#beforeW, this.#beforeH);
    doc.setSelection(this.#beforeSel);
    if (this.#afterRes !== undefined && this.#beforeRes !== undefined) {
      doc.setResolution(this.#beforeRes);
    }
  }
}
