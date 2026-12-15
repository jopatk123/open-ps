import type { RGBA } from '../lib/color';
import type { Rect } from '../lib/geometry';
import { intersectRect, roundOutRect } from '../lib/geometry';

/**
 * 像素表面。浏览器优先 OffscreenCanvas，Node 测试走 SoftwareCanvas。
 * 图层表面默认不开启 willReadFrequently（ARCHITECTURE §4.2）。
 */
export type Surface = OffscreenCanvas | HTMLCanvasElement | SoftwareCanvas;

export type Surface2D =
  OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | SoftwareContext;

export type PixelBlock = Pick<ImageData, 'data' | 'width' | 'height'>;

export class SoftwareCanvas {
  width: number;
  height: number;
  private buffer?: Uint8ClampedArray;
  get data() {
    return (this.buffer ??= new Uint8ClampedArray(this.width * this.height * 4));
  }

  constructor(width: number, height: number, data?: Uint8ClampedArray) {
    this.width = width;
    this.height = height;
    this.buffer = data;
  }

  getContext(id: '2d'): SoftwareContext {
    if (id !== '2d') throw new Error('SoftwareCanvas 只支持 2d 上下文');
    return new SoftwareContext(this);
  }
}

/** 调整层仅借用表面尺寸描述蒙版坐标，不分配 RGBA 缓冲。 */
export class AdjustmentSurface extends SoftwareCanvas {}
type SoftwareTransform = {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  fillStyle: string;
  globalAlpha: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

export class SoftwareContext {
  fillStyle = 'rgba(0,0,0,0)';
  globalAlpha = 1;
  font = '16px sans-serif';
  textAlign: CanvasTextAlign = 'left';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  #tx = 0;
  #ty = 0;
  #sx = 1;
  #sy = 1;
  readonly #stack: SoftwareTransform[] = [];

  constructor(private readonly canvas: SoftwareCanvas) {}

  save(): void {
    this.#stack.push({
      tx: this.#tx,
      ty: this.#ty,
      sx: this.#sx,
      sy: this.#sy,
      fillStyle: this.fillStyle,
      globalAlpha: this.globalAlpha,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
    });
  }

  restore(): void {
    const next = this.#stack.pop();
    if (!next) return;
    this.#tx = next.tx;
    this.#ty = next.ty;
    this.#sx = next.sx;
    this.#sy = next.sy;
    this.fillStyle = next.fillStyle;
    this.globalAlpha = next.globalAlpha;
    this.font = next.font;
    this.textAlign = next.textAlign;
    this.textBaseline = next.textBaseline;
  }

  translate(x: number, y: number): void {
    this.#tx += x * this.#sx;
    this.#ty += y * this.#sy;
  }

  scale(x: number, y: number): void {
    this.#sx *= x;
    this.#sy *= y;
  }

  measureText(text: string): TextMetrics {
    const width = [...text].length * softwareGlyphAdvance(this.font);
    return { width } as TextMetrics;
  }

  fillText(text: string, x: number, y: number): void {
    const size = softwareFontSize(this.font) * Math.abs(this.#sy);
    const advance = softwareGlyphAdvance(this.font) * Math.abs(this.#sx);
    const width = [...text].length * advance;
    let left = this.#tx + x * this.#sx;
    if (this.textAlign === 'center') left -= width / 2;
    else if (this.textAlign === 'right' || this.textAlign === 'end') left -= width;
    let top = this.#ty + y * this.#sy;
    if (this.textBaseline === 'alphabetic' || this.textBaseline === 'ideographic') {
      top -= size * 0.8;
    } else if (this.textBaseline === 'middle') {
      top -= size / 2;
    } else if (this.textBaseline === 'bottom') {
      top -= size;
    }
    const color = parseCssColor(this.fillStyle);
    const glyphs = [...text];
    for (let i = 0; i < glyphs.length; i++) {
      blitRect(
        this.canvas,
        left + i * advance,
        top,
        Math.max(1, advance * 0.8),
        size * 0.75,
        color,
        'copy',
      );
    }
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const color = parseCssColor(this.fillStyle);
    blitRect(
      this.canvas,
      this.#tx + x * this.#sx,
      this.#ty + y * this.#sy,
      w * this.#sx,
      h * this.#sy,
      color,
      'copy',
    );
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    blitRect(this.canvas, x, y, w, h, { r: 0, g: 0, b: 0, a: 0 }, 'copy');
  }

  drawImage(source: Surface, dx: number, dy: number): void {
    const src = readAll(source);
    blitImage(this.canvas, src, dx, dy, this.globalAlpha);
  }

  getImageData(x: number, y: number, w: number, h: number): ImageData {
    return { data: extractRect(this.canvas, x, y, w, h), width: w, height: h } as ImageData;
  }

  putImageData(data: PixelBlock, x: number, y: number): void {
    blitRaw(this.canvas, data.data, data.width, data.height, x, y);
  }
}

function canUseDomCanvas(): boolean {
  if (typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  return true;
}

export function createSurface(width: number, height: number): Surface {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas === 'function') {
    const c = new OffscreenCanvas(w, h);
    if (c.getContext('2d')) return c;
  }
  if (canUseDomCanvas()) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    if (c.getContext('2d')) return c;
  }
  return new SoftwareCanvas(w, h);
}

export function isSoftwareCanvas(s: Surface): s is SoftwareCanvas {
  return s instanceof SoftwareCanvas;
}

export function drawOnto(dest: Surface, src: Surface | CanvasImageSource, x = 0, y = 0): void {
  const ctx = get2d(dest) as {
    drawImage(image: Surface | CanvasImageSource, dx: number, dy: number): void;
  };
  ctx.drawImage(src, x, y);
}

export function get2d(s: Surface): Surface2D {
  if (s instanceof SoftwareCanvas) return s.getContext('2d');
  const ctx = (s as HTMLCanvasElement).getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 上下文');
  return ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
}

export function fillSurface(s: Surface, color: RGBA): void {
  if (s instanceof SoftwareCanvas) {
    const { data } = s;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = color.r;
      data[i + 1] = color.g;
      data[i + 2] = color.b;
      data[i + 3] = color.a;
    }
    return;
  }
  const ctx = get2d(s) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  ctx.fillStyle = `rgba(${color.r},${color.g},${color.b},${color.a / 255})`;
  ctx.fillRect(0, 0, s.width, s.height);
  ctx.restore();
}

export function cloneSurface(s: Surface): Surface {
  if (s instanceof AdjustmentSurface) return new AdjustmentSurface(s.width, s.height);
  if (s instanceof SoftwareCanvas) {
    return new SoftwareCanvas(s.width, s.height, new Uint8ClampedArray(s.data));
  }
  const next = createSurface(s.width, s.height);
  const ctx = get2d(next);
  ctx.drawImage(s, 0, 0);
  return next;
}

export function surfaceByteSize(s: Surface): number {
  return s instanceof AdjustmentSurface ? 0 : s.width * s.height * 4;
}

export function readPixels(s: Surface, rect: Rect): ImageData {
  const r = roundOutRect(rect);
  const ctx = get2d(s);
  return ctx.getImageData(r.x, r.y, Math.max(1, r.width), Math.max(1, r.height));
}

export function writePixels(s: Surface, data: PixelBlock, x: number, y: number): void {
  if (isSoftwareCanvas(s)) {
    s.getContext('2d').putImageData(data, x, y);
    return;
  }
  const image =
    data instanceof ImageData ? data : new ImageData(data.data, data.width, data.height);
  get2d(s).putImageData(image, x, y);
}

export function clearRect(s: Surface, rect: Rect): void {
  const clip = intersectRect(rect, { x: 0, y: 0, width: s.width, height: s.height });
  if (!clip) return;
  const ctx = get2d(s);
  ctx.clearRect(clip.x, clip.y, clip.width, clip.height);
}

function readAll(s: Surface): { width: number; height: number; data: Uint8ClampedArray } {
  if (s instanceof SoftwareCanvas) return { width: s.width, height: s.height, data: s.data };
  const ctx = get2d(s) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const img = ctx.getImageData(0, 0, s.width, s.height);
  return { width: img.width, height: img.height, data: img.data };
}

function softwareFontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : 16;
}

function softwareGlyphAdvance(font: string): number {
  return Math.max(1, softwareFontSize(font) * 0.6);
}

function parseCssColor(style: string): RGBA {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/.exec(style);
  if (!m) return { r: 0, g: 0, b: 0, a: 0 };
  const a = m[4] === undefined ? 255 : Math.round(Number(m[4]) * 255);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
}

function blitRect(
  dest: SoftwareCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  color: RGBA,
  _mode: 'copy',
): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(dest.width, Math.ceil(x + w));
  const y1 = Math.min(dest.height, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * dest.width + x0) * 4;
    for (let xx = x0; xx < x1; xx++) {
      dest.data[i] = color.r;
      dest.data[i + 1] = color.g;
      dest.data[i + 2] = color.b;
      dest.data[i + 3] = color.a;
      i += 4;
    }
  }
}

function extractRect(
  src: SoftwareCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let yy = 0; yy < h; yy++) {
    const sy = y + yy;
    if (sy < 0 || sy >= src.height) continue;
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx;
      if (sx < 0 || sx >= src.width) continue;
      const si = (sy * src.width + sx) * 4;
      const di = (yy * w + xx) * 4;
      out[di] = src.data[si]!;
      out[di + 1] = src.data[si + 1]!;
      out[di + 2] = src.data[si + 2]!;
      out[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

function blitRaw(
  dest: SoftwareCanvas,
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
): void {
  for (let yy = 0; yy < h; yy++) {
    const dy = y + yy;
    if (dy < 0 || dy >= dest.height) continue;
    for (let xx = 0; xx < w; xx++) {
      const dx = x + xx;
      if (dx < 0 || dx >= dest.width) continue;
      const di = (dy * dest.width + dx) * 4;
      const si = (yy * w + xx) * 4;
      dest.data[di] = data[si]!;
      dest.data[di + 1] = data[si + 1]!;
      dest.data[di + 2] = data[si + 2]!;
      dest.data[di + 3] = data[si + 3]!;
    }
  }
}

function blitImage(
  dest: SoftwareCanvas,
  src: { width: number; height: number; data: Uint8ClampedArray },
  dx: number,
  dy: number,
  alpha = 1,
): void {
  if (alpha <= 0) return;
  if (alpha >= 1 && isOpaqueBuffer(src.data)) {
    blitRaw(dest, src.data, src.width, src.height, dx, dy);
    return;
  }
  const x0 = Math.max(0, Math.floor(dx));
  const y0 = Math.max(0, Math.floor(dy));
  const x1 = Math.min(dest.width, Math.floor(dx) + src.width);
  const y1 = Math.min(dest.height, Math.floor(dy) + src.height);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const si = ((yy - Math.floor(dy)) * src.width + (xx - Math.floor(dx))) * 4;
      const di = (yy * dest.width + xx) * 4;
      const sa = ((src.data[si + 3] ?? 0) / 255) * alpha;
      if (sa <= 0) continue;
      const da = (dest.data[di + 3] ?? 0) / 255;
      const outA = sa + da * (1 - sa);
      const srcR = src.data[si] ?? 0;
      const srcG = src.data[si + 1] ?? 0;
      const srcB = src.data[si + 2] ?? 0;
      const dstR = dest.data[di] ?? 0;
      const dstG = dest.data[di + 1] ?? 0;
      const dstB = dest.data[di + 2] ?? 0;
      dest.data[di] = Math.round((srcR * sa + dstR * da * (1 - sa)) / outA);
      dest.data[di + 1] = Math.round((srcG * sa + dstG * da * (1 - sa)) / outA);
      dest.data[di + 2] = Math.round((srcB * sa + dstB * da * (1 - sa)) / outA);
      dest.data[di + 3] = Math.round(outA * 255);
    }
  }
}

function isOpaqueBuffer(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) < 255) return false;
  }
  return true;
}
