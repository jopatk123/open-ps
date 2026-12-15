import { aabbOf, type TransformBox } from '../../lib/affine';
import { intersectRect, type Rect } from '../../lib/geometry';
import { layerRect, type Layer } from '../Layer';
import type { Selection } from '../Selection';
import { fadePixelAlpha } from './pixelMix';
import { resamplePixels, type ResampleMethod } from './resample';
import type { PixelBlock } from '../surface';

export function cloneMask(mask: Uint8Array | undefined): Uint8Array | undefined {
  return mask ? new Uint8Array(mask) : undefined;
}

export function maskMatchesSurface(
  mask: Uint8Array | undefined,
  width: number,
  height: number,
): mask is Uint8Array {
  return !!mask && mask.length === width * height;
}

export function layerMaskAt(
  layer: Pick<Layer, 'mask' | 'surface'>,
  lx: number,
  ly: number,
): number {
  const mask = layer.mask;
  if (!mask) return 255;
  if (lx < 0 || ly < 0 || lx >= layer.surface.width || ly >= layer.surface.height) return 0;
  return mask[ly * layer.surface.width + lx] ?? 0;
}

export function projectSelectionToMask(layer: Layer, selection: Selection): Uint8Array {
  const w = layer.surface.width;
  const h = layer.surface.height;
  const out = new Uint8Array(w * h);
  const hit = intersectRect(layerRect(layer), {
    x: 0,
    y: 0,
    width: selection.width,
    height: selection.height,
  });
  if (!hit) return out;
  for (let y = 0; y < hit.height; y++) {
    const docY = hit.y + y;
    const ly = docY - layer.y;
    const row = ly * w + (hit.x - layer.x);
    for (let x = 0; x < hit.width; x++) {
      out[row + x] = selection.valueAt(hit.x + x, docY);
    }
  }
  return out;
}

export function invertMaskBytes(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = 255 - (mask[i] ?? 0);
  return out;
}

export function remappedMask(
  layer: Pick<Layer, 'mask' | 'surface' | 'x' | 'y'>,
  next: { x: number; y: number; width: number; height: number },
  fill = 255,
): Uint8Array | undefined {
  const src = layer.mask;
  if (!maskMatchesSurface(src, layer.surface.width, layer.surface.height)) return undefined;
  if (
    next.x === layer.x &&
    next.y === layer.y &&
    next.width === layer.surface.width &&
    next.height === layer.surface.height
  ) {
    return new Uint8Array(src);
  }
  const out = new Uint8Array(next.width * next.height);
  out.fill(fill);
  const x0 = Math.max(layer.x, next.x);
  const y0 = Math.max(layer.y, next.y);
  const x1 = Math.min(layer.x + layer.surface.width, next.x + next.width);
  const y1 = Math.min(layer.y + layer.surface.height, next.y + next.height);
  if (x1 <= x0 || y1 <= y0) return out;
  const span = x1 - x0;
  for (let y = y0; y < y1; y++) {
    const s = (y - layer.y) * layer.surface.width + (x0 - layer.x);
    const d = (y - next.y) * next.width + (x0 - next.x);
    out.set(src.subarray(s, s + span), d);
  }
  return out;
}

export function resampledMask(
  layer: Pick<Layer, 'mask' | 'surface'>,
  width: number,
  height: number,
  method: ResampleMethod,
): Uint8Array | undefined {
  const src = layer.mask;
  if (!maskMatchesSurface(src, layer.surface.width, layer.surface.height)) return undefined;
  if (width === layer.surface.width && height === layer.surface.height) return new Uint8Array(src);
  const scaled = resamplePixels(
    grayToPixels(src, layer.surface.width, layer.surface.height),
    width,
    height,
    method,
  );
  return pixelsToGray(scaled);
}

export function warpedMask(
  layer: Pick<Layer, 'mask' | 'surface' | 'x' | 'y'>,
  box: TransformBox,
  dest: Rect,
): Uint8Array | undefined {
  const src = layer.mask;
  if (!maskMatchesSurface(src, layer.surface.width, layer.surface.height)) return undefined;
  const srcRect = {
    x: layer.x,
    y: layer.y,
    width: layer.surface.width,
    height: layer.surface.height,
  };
  const out = new Uint8Array(dest.width * dest.height);
  if (Math.abs(box.width) < 1e-8 || Math.abs(box.height) < 1e-8) return out;
  const hit = intersectRect(dest, aabbOf(box));
  if (!hit) return out;
  const cos = Math.cos(box.rotation);
  const sin = Math.sin(box.rotation);
  const sx = srcRect.width / box.width;
  const sy = srcRect.height / box.height;
  for (let y = 0; y < hit.height; y++) {
    const wy = hit.y + y + 0.5 - box.cy;
    const dy = hit.y - dest.y + y;
    for (let x = 0; x < hit.width; x++) {
      const wx = hit.x + x + 0.5 - box.cx;
      const lx = wx * cos + wy * sin;
      const ly = -wx * sin + wy * cos;
      const u = lx * sx + srcRect.width / 2 - 0.5;
      const v = ly * sy + srcRect.height / 2 - 0.5;
      out[dy * dest.width + (hit.x - dest.x + x)] = sampleGray(
        src,
        srcRect.width,
        srcRect.height,
        u,
        v,
      );
    }
  }
  return out;
}

export function applyMaskToPixelBlock(
  block: PixelBlock,
  mask: Uint8Array | undefined,
  maskW: number,
  maskH: number,
  localX: number,
  localY: number,
  outside: 0 | 255 = 0,
): void {
  if (!mask) return;
  for (let y = 0; y < block.height; y++) {
    const ly = localY + y;
    if (ly < 0 || ly >= maskH) {
      if (outside === 0) zeroRow(block, y);
      continue;
    }
    const row = ly * maskW;
    for (let x = 0; x < block.width; x++) {
      const lx = localX + x;
      const m = lx < 0 || lx >= maskW ? outside : (mask[row + lx] ?? 0);
      if (m >= 255) continue;
      fadePixelAlpha(block.data, (y * block.width + x) * 4, m / 255);
    }
  }
}

export function applyLayerMaskToBlock(
  block: PixelBlock,
  layer: Pick<Layer, 'mask' | 'surface' | 'x' | 'y'>,
  destRect: Rect,
  originX = 0,
  originY = 0,
): void {
  if (!layer.mask) return;
  applyMaskToPixelBlock(
    block,
    layer.mask,
    layer.surface.width,
    layer.surface.height,
    destRect.x + originX - layer.x,
    destRect.y + originY - layer.y,
  );
}

export function blendMaskCoverage(
  dest: Uint8Array,
  destRect: Rect,
  coverage: Uint8Array,
  coverageRect: Rect,
  target: 0 | 255,
  opacity: number,
): void {
  const x0 = Math.max(destRect.x, coverageRect.x);
  const y0 = Math.max(destRect.y, coverageRect.y);
  const x1 = Math.min(destRect.x + destRect.width, coverageRect.x + coverageRect.width);
  const y1 = Math.min(destRect.y + destRect.height, coverageRect.y + coverageRect.height);
  const op = Math.max(0, Math.min(1, opacity));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ci = (y - coverageRect.y) * coverageRect.width + (x - coverageRect.x);
      const di = (y - destRect.y) * destRect.width + (x - destRect.x);
      dest[di] = blendMaskValue(dest[di]!, coverage[ci]!, target, op);
    }
  }
}

export function blendMaskValue(
  value: number,
  coverage: number,
  target: 0 | 255,
  opacity: number,
): number {
  const t = (coverage / 255) * opacity;
  return Math.round(value * (1 - t) + target * t);
}

export function selectionIntersectsLayer(layer: Layer, selection: Selection | null): boolean {
  if (!selection) return false;
  const hit = intersectRect(layerRect(layer), selection.bounds);
  if (!hit) return false;
  if (selection.isRectangular) return true;
  for (let y = hit.y; y < hit.y + hit.height; y++) {
    const start = y * selection.width + hit.x;
    for (let i = start; i < start + hit.width; i++) {
      if (selection.mask[i]) return true;
    }
  }
  return false;
}

export function canCreateLayerMask(
  layers: readonly Layer[],
  actingIds: readonly string[],
  selection: Selection | null,
): boolean {
  if (actingIds.length !== 1 || !selection) return false;
  const layer = layers.find((item) => item.id === actingIds[0]);
  return !!layer && !layer.locked && !layer.mask && selectionIntersectsLayer(layer, selection);
}

export function canInvertLayerMask(
  layers: readonly Pick<Layer, 'id' | 'locked' | 'mask' | 'adjustment'>[],
  actingIds: readonly string[],
): boolean {
  if (actingIds.length !== 1) return false;
  const layer = layers.find((item) => item.id === actingIds[0]);
  return !!layer && !layer.locked && (!!layer.mask || !!layer.adjustment);
}

export function grayToPixels(gray: Uint8Array, width: number, height: number): PixelBlock {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < gray.length; i++) {
    const g = gray[i] ?? 0;
    const di = i * 4;
    data[di] = g;
    data[di + 1] = g;
    data[di + 2] = g;
    data[di + 3] = 255;
  }
  return { data, width, height };
}

export function pixelsToGray(block: PixelBlock): Uint8Array {
  const gray = new Uint8Array(block.width * block.height);
  for (let i = 0; i < gray.length; i++) gray[i] = block.data[i * 4] ?? 0;
  return gray;
}

function sampleGray(src: Uint8Array, w: number, h: number, u: number, v: number): number {
  if (u <= -1 || v <= -1 || u >= w || v >= h) return 0;
  // 像素采样已经计算过边缘透明度，蒙版在同一采样范围内延用边缘灰度。
  u = Math.max(0, Math.min(w - 1, u));
  v = Math.max(0, Math.min(h - 1, v));
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const tx = u - x0;
  const ty = v - y0;
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const c00 = src[y0 * w + x0]!;
  const c10 = src[y0 * w + x1]!;
  const c01 = src[y1 * w + x0]!;
  const c11 = src[y1 * w + x1]!;
  return Math.round(
    c00 * (1 - tx) * (1 - ty) + c10 * tx * (1 - ty) + c01 * (1 - tx) * ty + c11 * tx * ty,
  );
}

function zeroRow(block: PixelBlock, y: number): void {
  const start = y * block.width * 4;
  block.data.fill(0, start, start + block.width * 4);
}
