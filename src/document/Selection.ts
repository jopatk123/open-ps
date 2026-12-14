import { intersectRect, unionRect, rectIsEmpty, type Point, type Rect } from '../lib/geometry';

export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect';

const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 };

const OUTLINE_THRESHOLD = 128;

/**
 * 文档尺寸的不可变选区 mask（ARCHITECTURE §4.3）。
 * 0 = 未选，255 = 完全选中，中间值为羽化权重。
 */
export class Selection {
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  readonly bounds: Rect;
  readonly isRectangular: boolean;

  private constructor(
    width: number,
    height: number,
    mask: Uint8Array,
    bounds: Rect,
    isRectangular: boolean,
    readonly selectedPixels = bounds.width * bounds.height,
  ) {
    this.width = width;
    this.height = height;
    this.mask = mask;
    this.bounds = bounds;
    this.isRectangular = isRectangular;
  }

  static empty(docW: number, docH: number): Selection {
    return new Selection(docW, docH, new Uint8Array(docW * docH), EMPTY, false);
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
    const bounds = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    return new Selection(docW, docH, mask, bounds, true);
  }

  /** 闭合多边形（偶数-奇数填充），像素中心在内部则为选中。少于 3 个点视为空。 */
  static fromPolygon(docW: number, docH: number, points: readonly Point[]): Selection {
    if (points.length < 3) return Selection.empty(docW, docH);
    return Selection.fromMask(docW, docH, fillPolygonMask(docW, docH, points));
  }

  /** 外接矩形内的椭圆；像素中心 4×4 超采样，边缘为抗锯齿灰度。 */
  static fromEllipse(docW: number, docH: number, rect: Rect): Selection {
    if (rect.width === 0 || rect.height === 0) return Selection.empty(docW, docH);
    return Selection.fromMask(docW, docH, fillEllipseMask(docW, docH, normalizeRect(rect)));
  }

  static fromMask(docW: number, docH: number, mask: Uint8Array): Selection {
    if (mask.length !== docW * docH) {
      throw new Error('选区 mask 尺寸必须等于文档宽高');
    }
    return Selection.#measure(docW, docH, mask, { x: 0, y: 0, width: docW, height: docH });
  }

  // 仅供已知区域外全为零的内部操作使用。
  static #measure(docW: number, docH: number, mask: Uint8Array, region: Rect) {
    const { bounds, isRectangular, selectedPixels } = measureMask(mask, docW, region);
    return new Selection(docW, docH, mask, bounds, isRectangular, selectedPixels);
  }

  isEmpty(): boolean {
    return rectIsEmpty(this.bounds);
  }

  /** 文档坐标下的 mask 值（0..255）；越界为 0。 */
  valueAt(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return 0;
    return this.mask[iy * this.width + ix] ?? 0;
  }

  contains(x: number, y: number): boolean {
    return this.valueAt(x, y) !== 0;
  }

  /** 蚂蚁线等值：PS 以 ≥128 为可见选区边。 */
  outlineAt(x: number, y: number): boolean {
    return this.valueAt(x, y) >= OUTLINE_THRESHOLD;
  }

  hasVisibleOutline(): boolean {
    if (this.isEmpty()) return false;
    const { x, y, width, height } = this.bounds;
    const w = this.width;
    for (let yy = y; yy < y + height; yy++) {
      const row = yy * w;
      for (let xx = x; xx < x + width; xx++) {
        if ((this.mask[row + xx] ?? 0) >= OUTLINE_THRESHOLD) return true;
      }
    }
    return false;
  }

  combine(other: Selection, mode: SelectionMode): Selection {
    if (other.width !== this.width || other.height !== this.height) {
      throw new Error('只能合并同一文档尺寸的选区');
    }
    if (mode === 'replace') return other;
    if (other.isEmpty()) return mode === 'intersect' ? other : this;
    if (this.isEmpty()) return mode === 'add' ? other : this;
    const overlap = intersectRect(this.bounds, other.bounds);
    if (!overlap && mode === 'subtract') return this;
    const region =
      mode === 'add'
        ? unionRect(this.bounds, other.bounds)
        : mode === 'subtract'
          ? this.bounds
          : overlap;
    if (!region) return Selection.empty(this.width, this.height);
    const out = new Uint8Array(this.mask.length);
    for (let y = region.y; y < region.y + region.height; y++) {
      const start = y * this.width + region.x;
      for (let i = start; i < start + region.width; i++) {
        const av = this.mask[i]!,
          bv = other.mask[i]!;
        if (mode === 'add') out[i] = Math.min(255, av + bv);
        else if (mode === 'subtract') out[i] = Math.max(0, av - bv);
        else out[i] = Math.round((av * bv) / 255);
      }
    }
    return Selection.#measure(this.width, this.height, out, region);
  }

  invert(): Selection {
    const out = new Uint8Array(this.mask.length);
    for (let i = 0; i < out.length; i++) out[i] = 255 - (this.mask[i] ?? 0);
    return Selection.fromMask(this.width, this.height, out);
  }

  /** 画布原点平移到 (originX, originY) 并改为新尺寸（画布大小 / 裁剪）。 */
  reframe(newW: number, newH: number, originX: number, originY: number): Selection {
    const ox = Math.round(originX);
    const oy = Math.round(originY);
    if (newW === this.width && newH === this.height && ox === 0 && oy === 0) return this;
    if (this.isEmpty()) return Selection.empty(newW, newH);
    const out = new Uint8Array(newW * newH);
    const { x: x0, y: y0, width: bw, height: bh } = this.bounds;
    for (let y = y0; y < y0 + bh; y++) {
      const ny = y + oy;
      if (ny < 0 || ny >= newH) continue;
      const row = y * this.width;
      const nrow = ny * newW;
      for (let x = x0; x < x0 + bw; x++) {
        const nx = x + ox;
        if (nx < 0 || nx >= newW) continue;
        out[nrow + nx] = this.mask[row + x]!;
      }
    }
    return Selection.fromMask(newW, newH, out);
  }

  /** 最近邻缩放到新文档尺寸（图像大小）。 */
  scale(newW: number, newH: number): Selection {
    if (newW === this.width && newH === this.height) return this;
    if (this.isEmpty()) return Selection.empty(newW, newH);
    const out = new Uint8Array(newW * newH);
    for (let y = 0; y < newH; y++) {
      const sy = Math.min(this.height - 1, Math.floor(((y + 0.5) * this.height) / newH));
      for (let x = 0; x < newW; x++) {
        const sx = Math.min(this.width - 1, Math.floor(((x + 0.5) * this.width) / newW));
        out[y * newW + x] = this.mask[sy * this.width + sx]!;
      }
    }
    return Selection.fromMask(newW, newH, out);
  }

  translate(dx: number, dy: number): Selection {
    const ox = Math.round(dx);
    const oy = Math.round(dy);
    if (ox === 0 && oy === 0) return this;
    if (this.isEmpty()) return this;
    const { width: w, height: h } = this;
    const target = { ...this.bounds, x: this.bounds.x + ox, y: this.bounds.y + oy };
    const region = intersectRect(target, { x: 0, y: 0, width: w, height: h });
    if (!region) return Selection.empty(w, h);
    const out = new Uint8Array(this.mask.length);
    for (let y = region.y; y < region.y + region.height; y++) {
      const start = (y - oy) * w + region.x - ox;
      out.set(this.mask.subarray(start, start + region.width), y * w + region.x);
    }
    if (region.width === target.width && region.height === target.height)
      return new Selection(w, h, out, target, this.isRectangular, this.selectedPixels);
    return Selection.#measure(w, h, out, region);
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

function fillEllipseMask(docW: number, docH: number, rect: Rect): Uint8Array {
  const mask = new Uint8Array(docW * docH);
  const rx = rect.width / 2;
  const ry = rect.height / 2;
  if (rx < 1e-6 || ry < 1e-6) return mask;
  const cx = rect.x + rx;
  const cy = rect.y + ry;
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(docW, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(docH, Math.ceil(rect.y + rect.height));
  const invRx = 1 / rx;
  const invRy = 1 / ry;
  for (let y = y0; y < y1; y++) {
    const row = y * docW;
    for (let x = x0; x < x1; x++) {
      let hits = 0;
      for (let sy = 0; sy < 4; sy++) {
        const py = (y + (sy + 0.5) / 4 - cy) * invRy;
        const py2 = py * py;
        for (let sx = 0; sx < 4; sx++) {
          const px = (x + (sx + 0.5) / 4 - cx) * invRx;
          if (px * px + py2 <= 1) hits++;
        }
      }
      if (hits) mask[row + x] = Math.round((hits * 255) / 16);
    }
  }
  return mask;
}

function fillPolygonMask(docW: number, docH: number, points: readonly Point[]): Uint8Array {
  const mask = new Uint8Array(docW * docH);
  const n = points.length;
  for (let y = 0; y < docH; y++) {
    const sy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % n]!;
      if (a.y === b.y) continue;
      const ascending = a.y < b.y;
      const low = ascending ? a : b;
      const high = ascending ? b : a;
      if (sy < low.y || sy >= high.y) continue;
      xs.push(low.x + ((sy - low.y) * (high.x - low.x)) / (high.y - low.y));
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    const row = y * docW;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const start = Math.max(0, Math.ceil(xs[k]! - 0.5));
      const end = Math.min(docW, Math.ceil(xs[k + 1]! - 0.5));
      if (end > start) mask.fill(255, row + start, row + end);
    }
  }
  return mask;
}

function measureMask(mask: Uint8Array, w: number, region: Rect) {
  let minX = w;
  let minY = region.y + region.height;
  let maxX = -1;
  let maxY = -1;
  let weight = 0;
  let solid = 0;
  for (let y = region.y; y < region.y + region.height; y++) {
    const row = y * w;
    for (let x = region.x; x < region.x + region.width; x++) {
      const v = mask[row + x] ?? 0;
      if (!v) continue;
      weight += v;
      if (v === 255) solid++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (weight === 0) return { bounds: EMPTY, isRectangular: false, selectedPixels: 0 };
  const bounds = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  return {
    bounds,
    selectedPixels: weight / 255,
    isRectangular: solid === bounds.width * bounds.height,
  };
}
