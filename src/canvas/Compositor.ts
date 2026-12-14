import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import type { GroupRef } from '../document/ops/layerGroups';
import { compositeLayers, type LivePaint, type TilePreview } from '../document/ops/compositeLayers';
import { createSurface, type Surface } from '../document/surface';
import { intersectRect, rectIsEmpty, roundOutRect, unionRect, type Rect } from '../lib/geometry';

/**
 * 文档尺寸的合成缓存。订阅 pixels/structure，按脏矩形重绘。
 */
export class Compositor {
  #cache: Surface;
  #dirty: Rect | null;
  #regions: Rect[] = [];
  readonly #unsub: () => void;
  #docW: number;
  #docH: number;
  readonly #doc: Document;

  constructor(doc: Document) {
    this.#doc = doc;
    this.#docW = doc.width;
    this.#docH = doc.height;
    this.#cache = createSurface(doc.width, doc.height);
    this.#dirty = { x: 0, y: 0, width: doc.width, height: doc.height };
    const offPixels = doc.events.on('pixels', (p) => {
      if (p.regions) this.#regions.push(...p.regions);
      else this.markDirty(p.rect);
    });
    const offStructure = doc.events.on('structure', () => this.markAllDirty());
    this.#unsub = () => {
      offPixels();
      offStructure();
    };
  }

  get cache(): Surface {
    return this.#cache;
  }

  dispose(): void {
    this.#unsub();
  }

  markDirty(rect: Rect): void {
    const bounds = { x: 0, y: 0, width: this.#docW, height: this.#docH };
    const hit = intersectRect(roundOutRect(rect), bounds);
    if (!hit) return;
    this.#dirty = unionRect(this.#dirty, hit);
  }

  markAllDirty(): void {
    this.#ensureSize();
    this.#regions = [];
    this.#dirty = { x: 0, y: 0, width: this.#docW, height: this.#docH };
  }

  composite(): Surface {
    this.#ensureSize();
    const dirty = this.#dirty;
    this.#dirty = null;
    for (const rect of this.#regions) {
      if (
        !dirty ||
        intersectRect(dirty, rect)?.width !== rect.width ||
        intersectRect(dirty, rect)?.height !== rect.height
      )
        compositeLayers(this.#doc.layers, this.#cache, rect, { groups: this.#doc.groups });
    }
    this.#regions = [];
    if (!dirty || rectIsEmpty(dirty)) return this.#cache;
    compositeLayers(this.#doc.layers, this.#cache, dirty, { groups: this.#doc.groups });
    return this.#cache;
  }

  #previews = new WeakMap<object, { revision: number; surface: Surface; rect: Rect }>();
  previewTiles(live: TilePreview, visible: Rect | null) {
    const patches = [];
    if (!visible) return [];
    for (const { key, revision, paint } of live.patches()) {
      if (!intersectRect(visible, paint.rect)) continue;
      let patch = this.#previews.get(key);
      if (!patch || patch.revision !== revision) {
        const next = this.compositeLive(paint);
        if (!next) continue;
        patch = { ...next, revision };
        this.#previews.set(key, patch);
      }
      patches.push(patch);
    }
    return patches;
  }

  /** 重绘含临时编辑的局部，供屏幕投影替换对应的缓存区域。 */
  compositeLive(
    live: LivePaint,
    stack?: { layers: readonly Layer[]; groups: readonly GroupRef[]; clip: Rect | null },
  ): { surface: Surface; rect: Rect } | null {
    this.#ensureSize();
    const bounds = intersectRect(roundOutRect(live.rect), {
      x: 0,
      y: 0,
      width: this.#docW,
      height: this.#docH,
    });
    if (!bounds || (stack && !stack.clip)) return null;
    const rect = stack?.clip ? intersectRect(bounds, roundOutRect(stack.clip)) : bounds;
    if (!rect) return null;
    const surface = createSurface(rect.width, rect.height);
    compositeLayers(stack?.layers ?? this.#doc.layers, surface, rect, {
      originX: rect.x,
      originY: rect.y,
      live,
      groups: stack?.groups ?? this.#doc.groups,
    });
    return { surface, rect };
  }

  #ensureSize(): void {
    const { width, height } = this.#doc;
    if (width === this.#docW && height === this.#docH) return;
    this.#docW = width;
    this.#docH = height;
    this.#cache = createSurface(width, height);
    this.#dirty = { x: 0, y: 0, width, height };
  }
}
