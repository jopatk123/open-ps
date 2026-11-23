import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import { cloneTextSource, type TextSource } from '../../Layer';
import { cloneSurface, surfaceByteSize, type Surface } from '../../surface';
import type { Command, CommandAffects } from '../Command';

export interface SurfaceSnapshot {
  surface: Surface;
  x: number;
  y: number;
  text?: TextSource;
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
    return 128 + surfaceByteSize(this.#before.surface) + surfaceByteSize(this.#after.surface);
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
    layer.surface = snap.surface;
    layer.x = snap.x;
    layer.y = snap.y;
    if (snap.text) layer.text = cloneTextSource(snap.text);
    else delete layer.text;
  }
}

export function snapshotSurface(layer: {
  surface: Surface;
  x: number;
  y: number;
  text?: TextSource;
}): SurfaceSnapshot {
  return {
    surface: layer.surface,
    x: layer.x,
    y: layer.y,
    text: layer.text ? cloneTextSource(layer.text) : undefined,
  };
}

function cloneSnapshot(snap: SurfaceSnapshot): SurfaceSnapshot {
  return {
    surface: cloneSurface(snap.surface),
    x: snap.x,
    y: snap.y,
    text: snap.text ? cloneTextSource(snap.text) : undefined,
  };
}
