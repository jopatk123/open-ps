import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import { isSoftwareCanvas, readPixels, type PixelBlock, type Surface } from '../document/surface';
import type { DocumentId, LayerId } from '../lib/id';

export const LAYER_THUMB_MAX = 30;

interface VersionEntry {
  version: number;
  surface: Surface;
  mask: Uint8Array | undefined;
}

const versions = new Map<DocumentId, Map<LayerId, VersionEntry>>();
const pendingPaints = new Map<HTMLCanvasElement, () => void>();
let paintFrame = 0;

export function layerThumbVersion(documentId: DocumentId, layerId: LayerId): number {
  return versions.get(documentId)?.get(layerId)?.version ?? 0;
}

export function syncLayerThumbVersions(doc: Document, dirtyLayerId?: LayerId): void {
  let map = versions.get(doc.id);
  if (!map) {
    map = new Map();
    versions.set(doc.id, map);
  }
  const live = new Set(doc.layers.map((layer) => layer.id));
  for (const id of [...map.keys()]) {
    if (!live.has(id)) map.delete(id);
  }
  for (const layer of doc.layers) {
    const prev = map.get(layer.id);
    if (!prev) {
      map.set(layer.id, { version: 1, surface: layer.surface, mask: layer.mask });
      continue;
    }
    if (prev.surface !== layer.surface || prev.mask !== layer.mask || dirtyLayerId === layer.id) {
      map.set(layer.id, { version: prev.version + 1, surface: layer.surface, mask: layer.mask });
    }
  }
}

export function discardLayerThumbs(documentId: DocumentId): void {
  versions.delete(documentId);
}

export function resetLayerThumbsForTests(): void {
  versions.clear();
  pendingPaints.clear();
  if (paintFrame) {
    cancelAnimationFrame(paintFrame);
    paintFrame = 0;
  }
}

export function thumbDisplaySize(width: number, height: number, max = LAYER_THUMB_MAX) {
  const scale = max / Math.max(width, height, 1);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function layerThumbPixels(layer: Layer): PixelBlock {
  const size = thumbDisplaySize(layer.surface.width, layer.surface.height);
  const src = isSoftwareCanvas(layer.surface)
    ? layer.surface.data
    : readPixels(layer.surface, {
        x: 0,
        y: 0,
        width: layer.surface.width,
        height: layer.surface.height,
      }).data;
  return downsamplePixels(src, layer.surface.width, layer.surface.height, size);
}

export function paintMaskThumb(canvas: HTMLCanvasElement, layer: Layer): void {
  const size = thumbDisplaySize(layer.surface.width, layer.surface.height);
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const gray = layer.mask ?? new Uint8Array(layer.surface.width * layer.surface.height).fill(255);
  const src = grayToRgba(gray, layer.surface.width, layer.surface.height);
  const block = downsamplePixels(src, layer.surface.width, layer.surface.height, size);
  const image =
    typeof ImageData === 'function'
      ? new ImageData(block.data, block.width, block.height)
      : (block as ImageData);
  ctx.putImageData(image, 0, 0);
}

function grayToRgba(gray: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < gray.length; i++) {
    const g = gray[i] ?? 0;
    const di = i * 4;
    data[di] = g;
    data[di + 1] = g;
    data[di + 2] = g;
    data[di + 3] = 255;
  }
  return data;
}

export function paintLayerThumb(canvas: HTMLCanvasElement, layer: Layer): void {
  const size = thumbDisplaySize(layer.surface.width, layer.surface.height);
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.imageSmoothingEnabled =
    size.width < layer.surface.width || size.height < layer.surface.height;
  if (!isSoftwareCanvas(layer.surface)) {
    ctx.drawImage(layer.surface as CanvasImageSource, 0, 0, size.width, size.height);
    return;
  }
  const block = layerThumbPixels(layer);
  const image =
    typeof ImageData === 'function'
      ? new ImageData(block.data, block.width, block.height)
      : (block as ImageData);
  ctx.putImageData(image, 0, 0);
}

export function cancelLayerThumbPaint(canvas: HTMLCanvasElement): void {
  pendingPaints.delete(canvas);
}

export function scheduleLayerThumbPaint(canvas: HTMLCanvasElement, paint: () => void): void {
  pendingPaints.set(canvas, paint);
  if (paintFrame || typeof requestAnimationFrame !== 'function') {
    if (!paintFrame && typeof requestAnimationFrame !== 'function') {
      pendingPaints.get(canvas)?.();
      pendingPaints.delete(canvas);
    }
    return;
  }
  paintFrame = requestAnimationFrame(() => {
    paintFrame = 0;
    const jobs = [...pendingPaints.values()];
    pendingPaints.clear();
    for (const job of jobs) job();
  });
}

function downsamplePixels(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  size: { width: number; height: number },
): PixelBlock {
  const data = new Uint8ClampedArray(size.width * size.height * 4);
  for (let y = 0; y < size.height; y++) {
    const sy = Math.min(srcH - 1, Math.floor(((y + 0.5) * srcH) / size.height));
    for (let x = 0; x < size.width; x++) {
      const sx = Math.min(srcW - 1, Math.floor(((x + 0.5) * srcW) / size.width));
      const si = (sy * srcW + sx) * 4;
      const di = (y * size.width + x) * 4;
      data[di] = src[si]!;
      data[di + 1] = src[si + 1]!;
      data[di + 2] = src[si + 2]!;
      data[di + 3] = src[si + 3]!;
    }
  }
  return { data, width: size.width, height: size.height };
}
