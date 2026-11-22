import { rectIsEmpty, type Rect } from '../lib/geometry';

export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect';

const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 };

/**
 * 文档尺寸的不可变选区 mask（ARCHITECTURE §4.3）。
 * 0 = 未选，255 = 选中；v1 无羽化。
 */
export class Selection {
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  readonly bounds: Rect;

  private constructor(width: number, height: number, mask: Uint8Array, bounds: Rect) {
    this.width = width;
    this.height = height;
    this.mask = mask;
    this.bounds = bounds;
  }

  static empty(docW: number, docH: number): Selection {
    return new Selection(docW, docH, new Uint8Array(docW * docH), EMPTY);
  }

  static fromRect(docW: number, docH: number, rect: Rect): Selection {
    if (rect.width === 0 || rect.height === 0) return Selection.empty(docW, docH);
    const n = normalizeRect(rect);
    const x0 = Math.max(0, Math.floor(n.x));
    const y0 = Math.max(0, Math.floor(n.y));
    const x1 = Math.min(docW, Math.ceil(n.x + n.width));
    const y1 = Math.min(docH, Math.ceil(n.y + n.height));
    if (x1 <= x0 || y1 <= y0) return Selection.empty(docW, docH);
    const mask = new Uint8Array(docW * docH);
    for (let y = y0; y < y1; y++) mask.fill(255, y * docW + x0, y * docW + x1);
    return new Selection(docW, docH, mask, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }

  static fromMask(docW: number, docH: number, mask: Uint8Array): Selection {
    if (mask.length !== docW * docH) {
      throw new Error('选区 mask 尺寸必须等于文档宽高');
    }
    return new Selection(docW, docH, mask, computeBounds(mask, docW, docH));
  }

  isEmpty(): boolean {
    return rectIsEmpty(this.bounds);
  }

  contains(x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;
    return (this.mask[iy * this.width + ix] ?? 0) !== 0;
  }

  combine(other: Selection, mode: SelectionMode): Selection {
    if (other.width !== this.width || other.height !== this.height) {
      throw new Error('只能合并同一文档尺寸的选区');
    }
    if (mode === 'replace') return other;
    const n = this.mask.length;
    const out = new Uint8Array(n);
    const a = this.mask;
    const b = other.mask;
    for (let i = 0; i < n; i++) {
      const av = a[i]!;
      const bv = b[i]!;
      if (mode === 'add') out[i] = av > bv ? av : bv;
      else if (mode === 'subtract') out[i] = bv ? 0 : av;
      else out[i] = av < bv ? av : bv;
    }
    return Selection.fromMask(this.width, this.height, out);
  }

  invert(): Selection {
    const out = new Uint8Array(this.mask.length);
    for (let i = 0; i < out.length; i++) out[i] = this.mask[i] ? 0 : 255;
    return Selection.fromMask(this.width, this.height, out);
  }

  translate(dx: number, dy: number): Selection {
    const ox = Math.round(dx);
    const oy = Math.round(dy);
    if (ox === 0 && oy === 0) return this;
    if (this.isEmpty()) return this;
    const { width: w, height: h } = this;
    const out = new Uint8Array(this.mask.length);
    const { x: x0, y: y0, width: bw, height: bh } = this.bounds;
    for (let y = y0; y < y0 + bh; y++) {
      const ny = y + oy;
      if (ny < 0 || ny >= h) continue;
      const row = y * w;
      const nrow = ny * w;
      for (let x = x0; x < x0 + bw; x++) {
        const nx = x + ox;
        if (nx < 0 || nx >= w) continue;
        out[nrow + nx] = this.mask[row + x]!;
      }
    }
    return Selection.fromMask(w, h, out);
  }

  equals(other: Selection | null): boolean {
    if (!other) return this.isEmpty();
    if (other === this) return true;
    if (other.width !== this.width || other.height !== this.height) return false;
    if (this.isEmpty()) return other.isEmpty();
    if (
      other.bounds.x !== this.bounds.x ||
      other.bounds.y !== this.bounds.y ||
      other.bounds.width !== this.bounds.width ||
      other.bounds.height !== this.bounds.height
    ) {
      return false;
    }
    const { x, y, width, height } = this.bounds;
    const w = this.width;
    for (let yy = y; yy < y + height; yy++) {
      const row = yy * w;
      for (let xx = x; xx < x + width; xx++) {
        if (this.mask[row + xx] !== other.mask[row + xx]) return false;
      }
    }
    return true;
  }
}

export function normalizeRect(rect: Rect): Rect {
  const x = rect.width < 0 ? rect.x + rect.width : rect.x;
  const y = rect.height < 0 ? rect.y + rect.height : rect.y;
  return { x, y, width: Math.abs(rect.width), height: Math.abs(rect.height) };
}

function computeBounds(mask: Uint8Array, w: number, h: number): Rect {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return EMPTY;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
