import { unionRect, type Rect } from '../../lib/geometry';
import type { LayerId } from '../../lib/id';
import type { Document } from '../Document';

/** 决定 execute 后发出的文档事件，以及是否算作未导出修改。 */
export type CommandAffects = 'structure' | 'path' | 'selection' | 'pixels';

export interface Command {
  readonly label: string;
  apply(doc: Document): void;
  revert(doc: Document): void;
  readonly byteSize: number;
  readonly affects?: CommandAffects;
  readonly changesSelection?: boolean;
  readonly pixelDirty?: { layerId: LayerId; rect: Rect; regions?: Rect[] };
}

/** 把多个命令合成一步撤销（例如向下合并）。 */
export class CompositeCommand implements Command {
  readonly label: string;
  readonly parts: readonly Command[];

  constructor(label: string, parts: readonly Command[]) {
    this.label = label;
    this.parts = [...parts];
  }

  get byteSize(): number {
    return this.parts.reduce((n, c) => n + c.byteSize, 0);
  }

  get affects(): CommandAffects {
    const kinds = this.parts.map((p) => p.affects ?? 'structure');
    if (kinds.every((k) => k === 'selection')) return 'selection';
    if (kinds.some((k) => k === 'structure')) return 'structure';
    return 'pixels';
  }

  get changesSelection(): boolean {
    return this.parts.some((part) => part.changesSelection || part.affects === 'selection');
  }

  get pixelDirty(): { layerId: LayerId; rect: Rect; regions?: Rect[] } | undefined {
    let dirty: { layerId: LayerId; rect: Rect; regions?: Rect[] } | undefined;
    const regions: Rect[] = [];
    for (const part of this.parts) {
      if (part.affects === 'selection') continue;
      const next = part.pixelDirty;
      if (!next || (dirty && dirty.layerId !== next.layerId)) return undefined;
      regions.push(...(next.regions ?? [next.rect]));
      dirty = { regions, layerId: next.layerId, rect: unionRect(dirty?.rect ?? null, next.rect) };
    }
    return dirty;
  }

  apply(doc: Document): void {
    for (const c of this.parts) c.apply(doc);
  }

  revert(doc: Document): void {
    for (let i = this.parts.length - 1; i >= 0; i--) this.parts[i]!.revert(doc);
  }
}
