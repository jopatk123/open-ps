import type { Selection } from '../../document/Selection';
import { intersectRect, unionRect, type Point, type Rect } from '../../lib/geometry';
import { noise, sampleTip, tipExtent, type TipOptions } from './tip';

/**
 * 文档坐标上的笔触覆盖度。满流量取最大值，低流量逐次逼近选区上限，不透明度留到合成时一次性乘上。
 */
export class CoverageMap {
  revision = 0;
  saturated = 0;
  get full() {
    return this.saturated === this.data.length;
  }
  painted: Rect | null = null;
  data: Uint8Array;
  rect: Rect;
  fractions?: Float32Array;
  constructor(rect: Rect) {
    this.rect = rect;
    this.data = new Uint8Array(rect.width * rect.height);
  }
  copy() {
    const result = new CoverageMap(this.rect);
    result.data.set(this.data);
    result.saturated = this.saturated;
    result.fractions = this.fractions?.slice();
    result.painted = this.painted;
    result.revision = this.revision;
    return result;
  }
  stamp(
    center: Point,
    options: TipOptions,
    selection: Selection | null,
    sample = sampleTip(options),
  ): void {
    const { size } = options;
    const bounds = this.rect;
    const flow = (options.flow ?? 100) / 100;
    const texture = (options.texture ?? 0) / 100;
    // 1px 笔尖始终落在指针所在的像素内。
    const cx = size === 1 ? Math.floor(center.x) + 0.5 : center.x;
    const cy = size === 1 ? Math.floor(center.y) + 0.5 : center.y;
    const edge = tipExtent(options);
    const x = Math.floor(cx - edge);
    const y = Math.floor(cy - edge);
    const hit = intersectRect(bounds, {
      x,
      y,
      width: Math.ceil(cx + edge) - x,
      height: Math.ceil(cy + edge) - y,
    });
    if (!hit) return;
    if (flow < 1 && !this.fractions) this.fractions = new Float32Array(this.data);
    let minX = hit.x + hit.width;
    let minY = hit.y + hit.height;
    let maxX = hit.x - 1;
    let maxY = hit.y - 1;
    for (let y = hit.y; y < hit.y + hit.height; y++) {
      for (let x = hit.x; x < hit.x + hit.width; x++) {
        const m = selection ? selection.valueAt(x, y) : 255;
        const i = (y - bounds.y) * bounds.width + x - bounds.x;
        if (m === 0 || this.data[i] === m) continue;
        const dx = x + 0.5 - cx,
          dy = y + 0.5 - cy;
        const amount = sample(dx, dy) * (texture ? 1 - noise(x, y) * texture : 1);
        if (amount <= 0) continue;
        const old = this.fractions?.[i] ?? this.data[i]!;
        const next = flow >= 1 ? Math.max(old, amount * m) : old + (m - old) * amount * flow;
        if (this.fractions) this.fractions[i] = next;
        const coverage = Math.round(next);
        if (this.data[i]! >= coverage) continue;
        this.data[i] = coverage;
        if (coverage === 255) this.saturated++;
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
}
