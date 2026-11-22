import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import {
  clearRect,
  createSurface,
  get2d,
  isSoftwareCanvas,
  readPixels,
  writePixels,
  type PixelBlock,
  type SoftwareCanvas,
  type Surface,
} from '../document/surface';
import type { RGBA } from '../lib/color';
import { intersectRect, rectIsEmpty, roundOutRect, unionRect, type Rect } from '../lib/geometry';
import type { LivePaint } from './livePaint';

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

  /** 在缓存之上重绘含实时笔触/浮动像素的局部，供屏幕投影叠在缓存上。 */
  compositeLive(live: LivePaint): { surface: Surface; rect: Rect } | null {
    this.#ensureSize();
    const rect = intersectRect(roundOutRect(live.rect), {
      x: 0,
      y: 0,
      width: this.#docW,
      height: this.#docH,
    });
    if (!rect) return null;
    const surface = createSurface(rect.width, rect.height);
    compositeLayers(this.#doc.layers, surface, rect, { originX: rect.x, originY: rect.y, live });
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

export function compositeLayers(
  layers: readonly Layer[],
  dest: Surface,
  dirty: Rect,
  opts: { originX?: number; originY?: number; live?: LivePaint } = {},
): void {
  const originX = opts.originX ?? 0;
  const originY = opts.originY ?? 0;
  const destBounds = { x: originX, y: originY, width: dest.width, height: dest.height };
  const clip = intersectRect(roundOutRect(dirty), destBounds);
  if (!clip) return;
  clearRect(dest, {
    x: clip.x - originX,
    y: clip.y - originY,
    width: clip.width,
    height: clip.height,
  });
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    drawLayer(dest, layer, clip, originX, originY);
    if (opts.live && opts.live.layerId === layer.id) {
      drawLive(dest, opts.live, clip, originX, originY, layer.opacity);
    }
  }
}

function drawLayer(dest: Surface, layer: Layer, clip: Rect, originX = 0, originY = 0): void {
  const layerRect = {
    x: layer.x,
    y: layer.y,
    width: layer.surface.width,
    height: layer.surface.height,
  };
  const hit = intersectRect(layerRect, clip);
  if (!hit) return;
  if (isSoftwareCanvas(dest)) {
    drawLayerSoftware(dest, layer, hit, originX, originY);
    return;
  }
  const ctx = get2d(dest) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x - originX, clip.y - originY, clip.width, clip.height);
  ctx.clip();
  ctx.globalAlpha = layer.opacity;
  ctx.drawImage(layer.surface as CanvasImageSource, layer.x - originX, layer.y - originY);
  ctx.restore();
}

function drawLayerSoftware(dest: Surface, layer: Layer, hit: Rect, originX = 0, originY = 0): void {
  if (!isSoftwareCanvas(dest)) return;
  const srcRect = {
    x: hit.x - layer.x,
    y: hit.y - layer.y,
    width: hit.width,
    height: hit.height,
  };
  const img = readPixels(layer.surface, srcRect);
  blendImageData(dest, img, hit.x - originX, hit.y - originY, layer.opacity);
}

function drawLive(
  dest: Surface,
  live: LivePaint,
  clip: Rect,
  originX: number,
  originY: number,
  layerOpacity: number,
): void {
  const hit = intersectRect(roundOutRect(live.rect), clip);
  if (!hit) return;
  if (live.type === 'brush') {
    const block = coverageToPixels(live.coverage, live.rect, hit, live.color, live.opacity);
    blendBlock(dest, block, hit.x - originX, hit.y - originY, layerOpacity);
    return;
  }
  const src = {
    x: hit.x - live.rect.x,
    y: hit.y - live.rect.y,
    width: hit.width,
    height: hit.height,
  };
  const slice = sliceBlock(live.pixels, src);
  blendBlock(dest, slice, hit.x - originX, hit.y - originY, layerOpacity);
}

function coverageToPixels(
  coverage: Uint8Array,
  rect: Rect,
  hit: Rect,
  color: RGBA,
  opacity: number,
): PixelBlock {
  const data = new Uint8ClampedArray(hit.width * hit.height * 4);
  const op = Math.max(0, Math.min(1, opacity));
  for (let y = 0; y < hit.height; y++) {
    for (let x = 0; x < hit.width; x++) {
      const ci = (hit.y - rect.y + y) * rect.width + (hit.x - rect.x + x);
      const a = Math.round(((coverage[ci] ?? 0) / 255) * op * color.a);
      if (a <= 0) continue;
      const i = (y * hit.width + x) * 4;
      data[i] = color.r;
      data[i + 1] = color.g;
      data[i + 2] = color.b;
      data[i + 3] = a;
    }
  }
  return { data, width: hit.width, height: hit.height };
}

function sliceBlock(block: PixelBlock, rect: Rect): PixelBlock {
  if (rect.x === 0 && rect.y === 0 && rect.width === block.width && rect.height === block.height) {
    return block;
  }
  const data = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const src = ((rect.y + y) * block.width + rect.x) * 4;
    data.set(block.data.subarray(src, src + rect.width * 4), y * rect.width * 4);
  }
  return { data, width: rect.width, height: rect.height };
}

function blendBlock(dest: Surface, img: PixelBlock, dx: number, dy: number, alpha: number): void {
  if (isSoftwareCanvas(dest)) {
    blendImageData(dest, img as ImageData, dx, dy, alpha);
    return;
  }
  const tmp = createSurface(img.width, img.height);
  writePixels(tmp, img, 0, 0);
  const ctx = get2d(dest) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(tmp as CanvasImageSource, dx, dy);
  ctx.restore();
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
