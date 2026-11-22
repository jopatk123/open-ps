import type { LayerId } from '../../../lib/id';
import type { Document } from '../../Document';
import type { Command } from '../Command';

export interface LayerProps {
  name: string;
  visible: boolean;
  opacity: number;
  x: number;
  y: number;
}

export class SetLayerPropsCommand implements Command {
  readonly label: string;
  readonly #layerId: LayerId;
  readonly #before: LayerProps;
  readonly #after: LayerProps;

  constructor(opts: { layerId: LayerId; before: LayerProps; after: LayerProps; label: string }) {
    this.#layerId = opts.layerId;
    this.#before = { ...opts.before };
    this.#after = { ...opts.after };
    this.label = opts.label;
  }

  get byteSize(): number {
    return 128 + this.#before.name.length * 2 + this.#after.name.length * 2;
  }

  apply(doc: Document): void {
    doc.applyLayerProps(this.#layerId, this.#after);
  }

  revert(doc: Document): void {
    doc.applyLayerProps(this.#layerId, this.#before);
  }
}

export function snapshotLayerProps(layer: {
  name: string;
  visible: boolean;
  opacity: number;
  x: number;
  y: number;
}): LayerProps {
  return {
    name: layer.name,
    visible: layer.visible,
    opacity: layer.opacity,
    x: layer.x,
    y: layer.y,
  };
}

export function layerPropsEqual(a: LayerProps, b: LayerProps): boolean {
  return (
    a.name === b.name &&
    a.visible === b.visible &&
    a.opacity === b.opacity &&
    a.x === b.x &&
    a.y === b.y
  );
}
