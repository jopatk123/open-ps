import type { Selection } from '../../document/Selection';
import { unionRect, type Rect } from '../../lib/geometry';
import { brushRadius, dabCoverage } from './dab';

/**
 * 文档坐标上的笔触覆盖度。同一笔内用 max 合并盖印，不透明度留到合成时一次性乘上。
 */
export class CoverageMap {
  rect: Rect | null = null;
  data: Uint8Array = new Uint8Array(0);

  get empty(): boolean {
    return this.rect === null;
  }

  stamp(
    cx: number,
    cy: number,
    sizePx: number,
    hardnessPct: number,
    docW: number,
    docH: number,
    selection: Selection | null,
  ): Rect | null {
    const radius = brushRadius(sizePx);
    const pad = Math.ceil(radius) + 1;
    const x0 = Math.max(0, Math.floor(cx - pad));
    const y0 = Math.max(0, Math.floor(cy - pad));
    const x1 = Math.min(docW, Math.ceil(cx + pad));
    const y1 = Math.min(docH, Math.ceil(cy + pad));
    if (x1 <= x0 || y1 <= y0) return null;
    this.#ensure(x0, y0, x1 - x0, y1 - y0);
    const hardness = hardnessPct / 100;
    const origin = this.rect!;
    let minX = x1;
    let minY = y1;
    let maxX = x0;
    let maxY = y0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (selection && !selection.contains(x, y)) continue;
        const a = dabCoverage(x + 0.5 - cx, y + 0.5 - cy, radius, hardness);
        if (a <= 0) continue;
        const i = (y - origin.y) * origin.width + (x - origin.x);
        const next = Math.max(this.data[i] ?? 0, Math.round(a * 255));
        this.data[i] = next;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX) return null;
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  }

  #ensure(x: number, y: number, width: number, height: number): void {
    const add = { x, y, width, height };
    if (!this.rect) {
      this.rect = add;
      this.data = new Uint8Array(width * height);
      return;
    }
    const next = unionRect(this.rect, add);
    if (
      next.x === this.rect.x &&
      next.y === this.rect.y &&
      next.width === this.rect.width &&
      next.height === this.rect.height
    ) {
      return;
    }
    const grown = new Uint8Array(next.width * next.height);
    const dx = this.rect.x - next.x;
    const dy = this.rect.y - next.y;
    for (let row = 0; row < this.rect.height; row++) {
      const src = row * this.rect.width;
      const dst = (row + dy) * next.width + dx;
      grown.set(this.data.subarray(src, src + this.rect.width), dst);
    }
    this.rect = next;
    this.data = grown;
  }
}
