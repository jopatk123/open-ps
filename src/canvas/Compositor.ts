import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import {
  clearRect,
  createSurface,
  get2d,
  isSoftwareCanvas,
  readPixels,
  type SoftwareCanvas,
  type Surface,
} from '../document/surface';
import { intersectRect, rectIsEmpty, roundOutRect, unionRect, type Rect } from '../lib/geometry';

/**
 * 文档尺寸的合成缓存。订阅 pixels/structure，按脏矩形重绘。
 */
export class Compositor {
  #cache: Surface;
  #dirty: Rect | null;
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
    const offPixels = doc.events.on('pixels', (p) => this.markDirty(p.rect));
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
    this.#dirty = { x: 0, y: 0, width: this.#docW, height: this.#docH };
  }

  composite(): Surface {
    this.#ensureSize();
    const dirty = this.#dirty;
    this.#dirty = null;
    if (!dirty || rectIsEmpty(dirty)) return this.#cache;
    compositeLayers(this.#doc.layers, this.#cache, dirty);
    return this.#cache;
  }

  #ensureSize(): void {
    const { width, height } = this.#doc;
    if (width === this.#docW && height === this.#docH) return;
    this.#docW = width;
    this.#docH = height;
    const next = createSurface(width, height);
    if (isSoftwareCanvas(next)) {
      next.getContext('2d').drawImage(this.#cache, 0, 0);
    } else if (!isSoftwareCanvas(this.#cache)) {
      get2d(next).drawImage(this.#cache, 0, 0);
    }
    this.#cache = next;
    this.#dirty = { x: 0, y: 0, width, height };
  }
}

export function compositeLayers(layers: readonly Layer[], dest: Surface, dirty: Rect): void {
  const clip =
    intersectRect(roundOutRect(dirty), { x: 0, y: 0, width: dest.width, height: dest.height }) ??
    null;
  if (!clip) return;
  clearRect(dest, clip);
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    drawLayer(dest, layer, clip);
  }
}

function drawLayer(dest: Surface, layer: Layer, clip: Rect): void {
  const layerRect = {
    x: layer.x,
    y: layer.y,
    width: layer.surface.width,
    height: layer.surface.height,
  };
  const hit = intersectRect(layerRect, clip);
  if (!hit) return;
  if (isSoftwareCanvas(dest)) {
    drawLayerSoftware(dest, layer, hit);
    return;
  }
  const ctx = get2d(dest) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.width, clip.height);
  ctx.clip();
  ctx.globalAlpha = layer.opacity;
  ctx.drawImage(layer.surface as CanvasImageSource, layer.x, layer.y);
  ctx.restore();
}

function drawLayerSoftware(dest: Surface, layer: Layer, hit: Rect): void {
  if (!isSoftwareCanvas(dest)) return;
  const srcRect = {
    x: hit.x - layer.x,
    y: hit.y - layer.y,
    width: hit.width,
    height: hit.height,
  };
  const img = readPixels(layer.surface, srcRect);
  blendImageData(dest, img, hit.x, hit.y, layer.opacity);
}

function blendImageData(
  dest: SoftwareCanvas,
  img: ImageData,
  dx: number,
  dy: number,
  alpha: number,
): void {
  const x0 = Math.max(0, Math.floor(dx));
  const y0 = Math.max(0, Math.floor(dy));
  const x1 = Math.min(dest.width, x0 + img.width);
  const y1 = Math.min(dest.height, y0 + img.height);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const si = ((yy - y0) * img.width + (xx - x0)) * 4;
      const di = (yy * dest.width + xx) * 4;
      const sa = ((img.data[si + 3] ?? 0) / 255) * alpha;
      if (sa <= 0) continue;
      const da = (dest.data[di + 3] ?? 0) / 255;
      const outA = sa + da * (1 - sa);
      const inv = da * (1 - sa);
      dest.data[di] = Math.round(((img.data[si] ?? 0) * sa + (dest.data[di] ?? 0) * inv) / outA);
      dest.data[di + 1] = Math.round(
        ((img.data[si + 1] ?? 0) * sa + (dest.data[di + 1] ?? 0) * inv) / outA,
      );
      dest.data[di + 2] = Math.round(
        ((img.data[si + 2] ?? 0) * sa + (dest.data[di + 2] ?? 0) * inv) / outA,
      );
      dest.data[di + 3] = Math.round(outA * 255);
    }
  }
}
