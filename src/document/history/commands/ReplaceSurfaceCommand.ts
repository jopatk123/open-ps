import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import { cloneTextSource, type TextSource } from '../../Layer';
import { cloneMask } from '../../ops/layerMask';
import { cloneSurface, surfaceByteSize, type Surface } from '../../surface';
import type { Command, CommandAffects } from '../Command';

export interface SurfaceSnapshot {
  name?: string;
  surface: Surface;
  x: number;
  y: number;
  text?: TextSource;
  mask?: Uint8Array;
}

export class ReplaceSurfaceCommand implements Command {
  readonly label: string;
  readonly affects: CommandAffects = 'structure';
  readonly #layerId: LayerId;
  readonly #before: SurfaceSnapshot;
  readonly #after: SurfaceSnapshot;

  constructor(opts: {
    layerId: LayerId;
    before: SurfaceSnapshot;
    after: SurfaceSnapshot;
    label: string;
  }) {
    this.#layerId = opts.layerId;
    this.#before = cloneSnapshot(opts.before);
    this.#after = cloneSnapshot(opts.after);
    this.label = opts.label;
  }

  get byteSize(): number {
    return (
      128 +
      surfaceByteSize(this.#before.surface) +
      surfaceByteSize(this.#after.surface) +
      (this.#before.mask?.byteLength ?? 0) +
      (this.#after.mask?.byteLength ?? 0)
    );
  }

  apply(doc: Document): void {
    this.#write(doc, this.#after);
  }

  revert(doc: Document): void {
    this.#write(doc, this.#before);
  }

  #write(doc: Document, snap: SurfaceSnapshot): void {
    const layer = doc.layerById(this.#layerId);
    if (!layer) return;
    if (snap.name !== undefined) layer.name = snap.name;
    layer.surface = snap.surface;
    layer.x = snap.x;
    layer.y = snap.y;
    if (snap.mask) layer.mask = new Uint8Array(snap.mask);
    else delete layer.mask;
    if (snap.text) layer.text = cloneTextSource(snap.text);
    else delete layer.text;
  }
}

export function snapshotSurface(layer: {
  surface: Surface;
  x: number;
  y: number;
  text?: TextSource;
  mask?: Uint8Array;
}): SurfaceSnapshot {
  return {
    surface: layer.surface,
    x: layer.x,
    y: layer.y,
    text: layer.text ? cloneTextSource(layer.text) : undefined,
    mask: cloneMask(layer.mask),
  };
}

function cloneSnapshot(snap: SurfaceSnapshot): SurfaceSnapshot {
  return {
    name: snap.name,
    surface: cloneSurface(snap.surface),
    x: snap.x,
    y: snap.y,
    text: snap.text ? cloneTextSource(snap.text) : undefined,
    mask: cloneMask(snap.mask),
  };
}
