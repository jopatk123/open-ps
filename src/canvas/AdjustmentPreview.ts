import type { Document } from '../document/Document';
import { Layer } from '../document/Layer';
import { compositeLayers } from '../document/ops/compositeLayers';
import {
  createSurface,
  writePixels,
  get2d,
  readPixels,
  isSoftwareCanvas,
  type Surface,
} from '../document/surface';
import type { Adjustment } from '../lib/adjustments/model';
import { luma } from '../lib/adjustments/colorAdjust';

function scaledLayer(layer: Layer, scale: number) {
  const x = Math.round(layer.x * scale),
    y = Math.round(layer.y * scale);
  const width = Math.max(1, Math.round((layer.x + layer.surface.width) * scale) - x);
  const height = Math.max(1, Math.round((layer.y + layer.surface.height) * scale) - y);
  let surface = layer.surface,
    mask = layer.mask;
  if (scale < 1) {
    if (!layer.adjustment) {
      surface = createSurface(width, height);
      const ctx = get2d(surface);
      if (isSoftwareCanvas(layer.surface) || isSoftwareCanvas(surface)) {
        const src = readPixels(layer.surface, {
          x: 0,
          y: 0,
          width: layer.surface.width,
          height: layer.surface.height,
        });
        const out = { width, height, data: new Uint8ClampedArray(width * height * 4) };
        for (let i = 0; i < width * height; i++) {
          const k = sampleIndex(i);
          out.data.set(src.data.subarray(k * 4, k * 4 + 4), i * 4);
        }
        writePixels(surface, out, 0, 0);
      } else
        (ctx as OffscreenCanvasRenderingContext2D).drawImage(layer.surface, 0, 0, width, height);
    }
    if (mask)
      mask = Uint8Array.from({ length: width * height }, (_, i) => layer.mask![sampleIndex(i)]!);
  }
  function sampleIndex(i: number) {
    const sx = Math.floor((((i % width) + 0.5) * layer.surface.width) / width);
    const sy = Math.floor(((Math.floor(i / width) + 0.5) * layer.surface.height) / height);
    return sy * layer.surface.width + sx;
  }
  return new Layer({ ...layer, width, height, x, y, surface, mask });
}

// 预览单独合成，拖动过程中工程、自动草稿和历史始终读取已提交的参数。
export class AdjustmentPreview {
  readonly surface: Surface;
  readonly layers: Layer[];
  readonly target: Layer;
  private previewStack?: Layer[];
  readonly rect;
  readonly revision;
  constructor(
    readonly doc: Document,
    limit = 640000,
  ) {
    const total = doc.layers.reduce((n, l) => n + l.surface.width * l.surface.height, 0);
    const scale = Math.min(
      1,
      Math.sqrt(limit / (doc.width * doc.height)),
      Math.sqrt(8000000 / total),
    );
    this.rect = {
      x: 0,
      y: 0,
      width: Math.max(1, Math.round(doc.width * scale)),
      height: Math.max(1, Math.round(doc.height * scale)),
    };
    this.surface = createSurface(this.rect.width, this.rect.height);
    this.layers = doc.layers.map((l) => scaledLayer(l, scale));
    this.target = this.layers[doc.layerIndex(doc.activeLayerId)]!;
    this.revision = doc.history.revision;
  }
  render(value: Adjustment) {
    this.target.adjustment = value;
    // 拖动期间下方的合成不变。剪贴调整必须保留基底的独立颜色和透明度。
    if (!this.previewStack) {
      const index = this.layers.indexOf(this.target);
      if (value.clipped || index === 0) this.previewStack = this.layers;
      else {
        const lower = new Layer({ ...this.rect, name: '' });
        compositeLayers(this.layers.slice(0, index), lower.surface, this.rect, {
          groups: this.doc.groups,
        });
        this.previewStack = [lower, ...this.layers.slice(index)];
      }
    }
    compositeLayers(this.previewStack, this.surface, this.rect, { groups: this.doc.groups });
  }
  histogram(channel: number) {
    let layers = this.layers.slice(0, this.layers.indexOf(this.target));
    if (this.target.adjustment?.clipped) {
      let i = layers.length - 1;
      while (i >= 0 && layers[i]?.adjustment?.clipped) i--;
      layers = i >= 0 && !layers[i]?.adjustment ? layers.slice(i) : [];
    }
    compositeLayers(layers, this.surface, this.rect, { groups: this.doc.groups });
    const { data } = readPixels(this.surface, this.rect);
    const bins = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const index = channel
        ? data[i + channel - 1]!
        : Math.round(luma(data[i]!, data[i + 1]!, data[i + 2]!));
      bins[index] = bins[index]! + 1;
    }
    const max = Math.max(1, ...bins);
    return Array.from(bins, (n) => Math.sqrt(n / max));
  }
}
