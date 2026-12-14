import { sampleTip } from './tip';
import { CompositeCommand, type Command } from '../../document/history/Command';
import type { LivePaint } from '../../document/ops/compositeLayers';
import type { Selection } from '../../document/Selection';
import { intersectRect, type Point, type Rect } from '../../lib/geometry';
import type { ToolContext } from '../Tool';
import { CoverageMap } from './CoverageMap';

const SIDE = 128;
type Tile = CoverageMap & { painted: Rect; rect: Rect };

export class TiledCoverage {
  readonly tiles = new Map<number, Tile>();
  changed = false;
  // 仅复制临时末端接触的块，避免把预览累积到正式流量。
  fork() {
    const copy = new TiledCoverage();
    for (const [key, tile] of this.tiles) copy.tiles.set(key, tile);
    copy.base = this;
    copy.changed = true;
    return copy;
  }
  private base?: TiledCoverage;

  stamp(
    at: Point,
    options: Parameters<CoverageMap['stamp']>[1],
    bounds: Rect,
    selection: Selection | null,
  ) {
    const sample = sampleTip(options);
    const r = options.size / 2 + 1;
    const area = intersectRect(bounds, { x: at.x - r, y: at.y - r, width: r * 2, height: r * 2 });
    if (!area) return;
    for (let y = Math.floor(area.y / SIDE) * SIDE; y < area.y + area.height; y += SIDE) {
      for (let x = Math.floor(area.x / SIDE) * SIDE; x < area.x + area.width; x += SIDE) {
        const key = y * 65536 + x;
        const clip = intersectRect(bounds, { x, y, width: SIDE, height: SIDE })!;
        let tile: CoverageMap = this.tiles.get(key) ?? new CoverageMap(clip);
        if (this.base?.tiles.get(key) === tile) tile = tile.copy();
        const revision = tile.revision;
        tile.stamp(at, options, selection, sample);
        if (tile.revision === revision) continue;
        this.changed = true;
        this.tiles.set(key, tile as Tile);
      }
    }
  }

  publish(ctx: ToolContext, describe: (tile: Tile) => LivePaint) {
    if (!this.changed) return;
    this.changed = false;
    const tiles = this.tiles;
    const first = tiles.values().next().value;
    if (!first) {
      ctx.setLivePaint(null);
      ctx.requestRender();
      return;
    }
    ctx.setLivePaint({
      ...describe(first),
      tiles: {
        *patches() {
          for (const tile of tiles.values())
            yield { key: tile, revision: tile.revision, paint: describe(tile) };
        },
      },
    });
    ctx.requestRender();
  }

  command(make: (tile: Tile) => Command | null) {
    const parts: Command[] = [];
    for (const tile of this.tiles.values()) {
      const patch = make(tile);
      if (patch) parts.push(patch);
    }
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0]! : new CompositeCommand(parts[0]!.label, parts);
  }
}
