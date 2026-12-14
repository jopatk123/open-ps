import type { Selection } from '../../document/Selection';
import { intersectRect, unionRect, type Point, type Rect } from '../../lib/geometry';
import { brushRadius, dabCoverage } from './dab';

/**
 * 文档坐标上的笔触覆盖度。同一笔内用 max 合并盖印，不透明度留到合成时一次性乘上。
 */
export class CoverageMap {
  revision = 0;
  rect: Rect | null = null;
  painted: Rect | null = null;
  data: Uint8Array = new Uint8Array(0);

  stamp(
    center: Point,
    options: { size: number; hardness: number },
    bounds: Rect,
    selection: Selection | null,
  ): void {
    const { size, hardness } = options;
    // 1px 笔尖始终落在指针所在的像素内。
    const cx = size === 1 ? Math.floor(center.x) + 0.5 : center.x;
    const cy = size === 1 ? Math.floor(center.y) + 0.5 : center.y;
    const radius = brushRadius(size);
    const x = Math.floor(cx - radius);
    const y = Math.floor(cy - radius);
    const hit = intersectRect(bounds, {
      x,
      y,
      width: Math.ceil(cx + radius) - x,
      height: Math.ceil(cy + radius) - y,
    });
    if (!hit) return;
    this.#ensure(hit.x, hit.y, hit, bounds);
    this.#ensure(hit.x + hit.width - 1, hit.y + hit.height - 1, hit, bounds);
    let minX = hit.x + hit.width;
    let minY = hit.y + hit.height;
    let maxX = hit.x - 1;
    let maxY = hit.y - 1;
    for (let y = hit.y; y < hit.y + hit.height; y++) {
      for (let x = hit.x; x < hit.x + hit.width; x++) {
        const m = selection ? selection.valueAt(x, y) : 255;
        if (m === 0) continue;
        const coverage = Math.round(
          (dabCoverage(x + 0.5 - cx, y + 0.5 - cy, radius, hardness / 100) * 255 * m) / 255,
        );
        if (coverage === 0) continue;
        const rect = this.rect!;
        const i = (y - rect.y) * rect.width + (x - rect.x);
        if (this.data[i]! >= coverage) continue;
        this.data[i] = coverage;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    if (minX <= maxX) {
      this.revision++;
      this.painted = unionRect(this.painted, {
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
      });
    }
  }

  #ensure(x: number, y: number, hit: Rect, bounds: Rect): Rect {
    const rect = this.rect;
    if (!rect) {
      this.rect = hit;
      this.data = new Uint8Array(hit.width * hit.height);
      return hit;
    }
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    if (x >= rect.x && y >= rect.y && x < right && y < bottom) return rect;

    // 按现有容量扩展，避免拖动每跨过一列或一行都复制整个笔触。
    const growX = Math.max(16, Math.ceil(rect.width / 2));
    const growY = Math.max(16, Math.ceil(rect.height / 2));
    const left = x < rect.x ? Math.max(bounds.x, Math.min(hit.x, rect.x - growX)) : rect.x;
    const top = y < rect.y ? Math.max(bounds.y, Math.min(hit.y, rect.y - growY)) : rect.y;
    const endX =
      x >= right
        ? Math.min(bounds.x + bounds.width, Math.max(hit.x + hit.width, right + growX))
        : right;
    const endY =
      y >= bottom
        ? Math.min(bounds.y + bounds.height, Math.max(hit.y + hit.height, bottom + growY))
        : bottom;
    const next = { x: left, y: top, width: endX - left, height: endY - top };
    const grown = new Uint8Array(next.width * next.height);
    const dx = rect.x - next.x;
    const dy = rect.y - next.y;
    for (let row = 0; row < rect.height; row++) {
      const src = row * rect.width;
      grown.set(this.data.subarray(src, src + rect.width), (row + dy) * next.width + dx);
    }
    this.rect = next;
    this.data = grown;
    return next;
  }
}
