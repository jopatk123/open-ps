import type { Rect } from '../../../lib/geometry';
import type { LayerId } from '../../../lib/id';
import type { TextSource } from '../../Layer';
import type { Document } from '../../Document';
import { writePixels } from '../../surface';
import type { Command, CommandAffects } from '../Command';

export interface PixelBlock {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export class PixelPatchCommand implements Command {
  readonly label: string;
  readonly affects: CommandAffects = 'pixels';
  readonly pixelDirty: { layerId: LayerId; rect: Rect };
  readonly #before: PixelBlock;
  readonly #after: PixelBlock;
  readonly #text?: TextSource;

  constructor(opts: {
    layerId: LayerId;
    rect: Rect;
    before: PixelBlock;
    after: PixelBlock;
    label: string;
    text?: TextSource;
  }) {
    this.pixelDirty = { layerId: opts.layerId, rect: { ...opts.rect } };
    this.#before = opts.before;
    this.#after = opts.after;
    this.#text = opts.text;
    this.label = opts.label;
  }

  get byteSize(): number {
    return 128 + this.#before.data.byteLength + this.#after.data.byteLength;
  }

  apply(doc: Document): void {
    this.#write(doc, this.#after, true);
  }

  revert(doc: Document): void {
    this.#write(doc, this.#before, false);
  }

  #write(doc: Document, block: PixelBlock, applying: boolean): void {
    const layer = doc.layerById(this.pixelDirty.layerId);
    if (!layer) return;
    const { x, y } = this.pixelDirty.rect;
    writePixels(layer.surface, block as ImageData, x - layer.x, y - layer.y);
    if (!this.#text) return;
    if (applying) delete layer.text;
    else layer.text = { ...this.#text };
  }
}
