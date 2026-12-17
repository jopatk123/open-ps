import type { WorkPath } from '../document/workPath';
import { Emitter } from '../lib/emitter';
import type { Rect } from '../lib/geometry';
import { createId, type DocumentId, type LayerId } from '../lib/id';
import { DEFAULT_RESOLUTION, isValidResolution, normalizeResolution } from '../lib/units';
import type { Command } from './history/Command';
import { History } from './history/History';
import type { LayerProps } from './history/commands/SetLayerPropsCommand';
import type { Layer } from './Layer';
import { snapshotGroups, type LayerGroup } from './LayerGroup';
import { groupsAreContiguous, syncGroupMemberOrder } from './ops/layerGroups';
import type { Selection } from './Selection';

export interface ViewState {
  /** 1 = 100% */
  zoom: number;
  panX: number;
  panY: number;
  /** 是否已做过一次适合窗口（新文档只自动适配一次） */
  fitted: boolean;
}

export type DocumentEvents = {
  pixels: { layerId: LayerId; rect: Rect; regions?: Rect[] };
  structure: void;
  selection: void;
  history: void;
};

export class Document {
  readonly id: DocumentId;
  name: string;
  width: number;
  height: number;
  /** 像素/英寸，只影响物理尺寸换算与导出元数据，不改变像素。 */
  resolution: number;
  readonly layers: Layer[] = [];
  groups: LayerGroup[] = [];
  activeLayerId: LayerId = '';
  workPath: WorkPath | null;
  selection: Selection | null = null;
  readonly history: History;
  readonly view: ViewState;
  /** 图层命名用的下一个序号（"图层 N"）。 */
  nextLayerNumber: number;
  /** 图层组命名用的下一个序号（"组 N"）。 */
  nextGroupNumber: number;
  readonly events = new Emitter<DocumentEvents>();

  constructor(init: {
    workPath?: WorkPath;
    id?: DocumentId;
    name: string;
    width: number;
    height: number;
    resolution?: number;
    layers: Layer[];
    groups?: LayerGroup[];
    activeLayerId?: LayerId;
    nextLayerNumber?: number;
    nextGroupNumber?: number;
    zoom?: number;
    budgetBytes?: number;
  }) {
    this.id = init.id ?? createId('doc');
    this.workPath = init.workPath ?? null;
    this.name = init.name;
    this.width = init.width;
    this.height = init.height;
    this.resolution = isValidResolution(init.resolution)
      ? normalizeResolution(init.resolution)
      : DEFAULT_RESOLUTION;
    this.layers.push(...init.layers);
    this.groups.push(...(init.groups ?? []));
    const first = this.layers.at(-1);
    this.activeLayerId = init.activeLayerId ?? first?.id ?? '';
    this.nextLayerNumber = init.nextLayerNumber ?? this.layers.length + 1;
    this.nextGroupNumber = init.nextGroupNumber ?? this.groups.length + 1;
    this.view = { zoom: init.zoom ?? 1, panX: 0, panY: 0, fitted: false };
    this.history = new History({ budgetBytes: init.budgetBytes });
  }

  get dirty(): boolean {
    return this.history.dirty;
  }

  /** 记录已导出的修订（不入历史）。 */
  markClean(revision: number): void {
    this.history.markClean(revision);
    this.events.emit('history');
  }

  markUnsaved(): void {
    this.history.markUnsaved();
    this.events.emit('history');
  }

  get activeLayer(): Layer | undefined {
    return this.layerById(this.activeLayerId);
  }

  layerById(id: LayerId): Layer | undefined {
    return this.layers.find((l) => l.id === id);
  }

  layerIndex(id: LayerId): number {
    return this.layers.findIndex((l) => l.id === id);
  }

  groupById(id: string): LayerGroup | undefined {
    return this.groups.find((group) => group.id === id);
  }

  setGroups(groups: readonly LayerGroup[]): void {
    this.groups.splice(0, this.groups.length, ...snapshotGroups(groups));
  }

  execute(cmd: Command): void {
    this.history.execute(this, cmd);
    this.emitCommandEffects(cmd);
  }

  commit(cmd: Command): void {
    this.history.commit(cmd);
    this.emitCommandEffects(cmd);
  }

  undo(): void {
    const cmd = this.history.undoCommand;
    if (!cmd) return;
    this.history.undo(this);
    this.emitCommandEffects(cmd);
  }

  redo(): void {
    const cmd = this.history.redoCommand;
    if (!cmd) return;
    this.history.redo(this);
    this.emitCommandEffects(cmd);
  }

  setSelection(next: Selection | null): void {
    this.selection = next && !next.isEmpty() ? next : null;
  }

  notifyPixels(layerId: LayerId, rect: Rect): void {
    this.events.emit('pixels', { layerId, rect });
  }

  setActiveLayer(id: LayerId): void {
    if (!this.layerById(id) && this.layers.length > 0) return;
    this.activeLayerId = id;
  }

  /** 不入历史：切换当前图层（与 PS 一致）。 */
  selectLayer(id: LayerId): void {
    if (this.activeLayerId === id || !this.layerById(id)) return;
    this.activeLayerId = id;
    this.events.emit('structure');
  }

  insertLayer(layer: Layer, index: number): void {
    const i = Math.max(0, Math.min(this.layers.length, index));
    this.layers.splice(i, 0, layer);
  }

  extractLayer(index: number): Layer {
    const layer = this.layers[index];
    if (!layer) throw new Error(`没有下标 ${index} 的图层`);
    this.layers.splice(index, 1);
    return layer;
  }

  moveLayer(from: number, to: number): void {
    if (from === to) return;
    if (from < 0 || from >= this.layers.length || to < 0 || to >= this.layers.length) return;
    const order = this.layers.map((layer) => layer.id);
    const [moved] = order.splice(from, 1);
    if (!moved) return;
    order.splice(to, 0, moved);
    this.setLayerOrder(order);
  }

  setLayerOrder(order: readonly LayerId[]): void {
    if (order.length !== this.layers.length) return;
    const map = new Map(this.layers.map((layer) => [layer.id, layer]));
    const next = [];
    for (const id of order) {
      const layer = map.get(id);
      if (!layer) return;
      map.delete(id);
      next.push(layer);
    }
    if (map.size > 0 || !groupsAreContiguous(order, this.groups)) return;
    this.layers.splice(0, this.layers.length, ...next);
    if (this.groups.length) this.groups = syncGroupMemberOrder(order, this.groups);
  }

  applyLayerProps(id: LayerId, props: LayerProps): void {
    const layer = this.layerById(id);
    if (!layer) return;
    layer.name = props.name;
    layer.visible = props.visible;
    layer.opacity = props.opacity;
    layer.blendMode = props.blendMode;
    layer.locked = props.locked;
    layer.x = props.x;
    layer.y = props.y;
  }

  setSize(width: number, height: number): void {
    this.width = Math.round(width);
    this.height = Math.round(height);
  }

  setResolution(resolution: number): void {
    if (isValidResolution(resolution)) this.resolution = normalizeResolution(resolution);
  }

  notifyStructure(): void {
    this.events.emit('structure');
  }

  private emitCommandEffects(cmd: Command): void {
    const kind = cmd.affects ?? 'structure';
    if (kind === 'structure') this.events.emit('structure');
    if (kind === 'pixels') {
      const dirty = cmd.pixelDirty;
      if (dirty) this.events.emit('pixels', dirty);
      else this.events.emit('structure');
    }
    if (kind === 'selection' || cmd.changesSelection) {
      this.events.emit('selection');
    }
    this.events.emit('history');
  }
}
