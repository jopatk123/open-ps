import type { RGBA } from '../../lib/color';
import { intersectRect, roundOutRect, type Point, type Rect } from '../../lib/geometry';
import type { LayerId } from '../../lib/id';
import type { Layer } from '../Layer';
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
} from '../surface';
import { blendCloneCoverage, blendCoverage } from './blendCoverage';
import type { TransformBox } from '../../lib/affine';
import { stampAffine } from './affineSample';
import { eraseSprite, layerRect, stampSprite } from './floatPixels';

/** 文档图层在指针操作期间的临时预览。 */
export type LivePaint =
  | {
      type: 'brush';
      layerId: LayerId;
      rect: Rect;
      coverageRect: Rect;
      /** 与 coverageRect 同尺寸，0..255 覆盖度；笔触内不叠加 */
      coverage: Uint8Array;
      color: RGBA;
      opacity: number;
    }
  | {
      type: 'clone';
      layerId: LayerId;
      rect: Rect;
      coverageRect: Rect;
      coverage: Uint8Array;
      source: PixelBlock;
      sourceOrigin: Point;
      offset: Point;
      opacity: number;
    }
  | {
      type: 'movePixels';
      layerId: LayerId;
      rect: Rect;
      from: Rect;
      to: Rect;
      pixels: PixelBlock;
    }
  | {
      type: 'moveLayer';
      layerId: LayerId;
      rect: Rect;
      offset: Point;
    }
  | {
      type: 'hideLayer';
      layerId: LayerId;
      rect: Rect;
    }
  | {
      type: 'transform';
      layerId: LayerId;
      rect: Rect;
      source: PixelBlock | null;
      sourceRect: Rect;
      box: TransformBox;
      erase: boolean;
    };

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
    const live = opts.live?.layerId === layer.id ? opts.live : undefined;
    drawLayer(dest, layer, clip, destBounds, live);
  }
}

function drawLayer(dest: Surface, layer: Layer, clip: Rect, bounds: Rect, live?: LivePaint): void {
  if (live?.type === 'hideLayer') return;
  if (live?.type === 'transform') {
    drawTransform(dest, layer, clip, bounds, live);
    return;
  }
  const rect = layerRect(layer);
  if (live?.type === 'moveLayer') {
    rect.x += live.offset.x;
    rect.y += live.offset.y;
  }
  const hit = intersectRect(rect, clip);
  if (!hit) return;
  if ((live && live.type !== 'moveLayer') || isSoftwareCanvas(dest)) {
    const block = readPixels(layer.surface, {
      x: hit.x - rect.x,
      y: hit.y - rect.y,
      width: hit.width,
      height: hit.height,
    });
    if (live?.type === 'brush') {
      blendCoverage(block, hit, live.coverage, live.coverageRect, live.color, live.opacity);
    } else if (live?.type === 'clone') {
      blendCloneCoverage(
        block,
        hit,
        live.coverage,
        live.coverageRect,
        live.source,
        live.sourceOrigin,
        live.offset,
        live.opacity,
      );
    } else if (live?.type === 'movePixels') {
      eraseSprite(block, hit, live.pixels, live.from);
      stampSprite(block, hit, live.pixels, live.to);
    }
    blendBlock(dest, block, hit.x - bounds.x, hit.y - bounds.y, layer.opacity);
    return;
  }
  const ctx = get2d(dest) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x - bounds.x, clip.y - bounds.y, clip.width, clip.height);
  ctx.clip();
  ctx.globalAlpha = layer.opacity;
  ctx.drawImage(layer.surface as CanvasImageSource, rect.x - bounds.x, rect.y - bounds.y);
  ctx.restore();
}

function drawTransform(
  dest: Surface,
  layer: Layer,
  clip: Rect,
  bounds: Rect,
  live: Extract<LivePaint, { type: 'transform' }>,
): void {
  if (!live.source) {
    drawLayer(dest, layer, clip, bounds);
    return;
  }
  const hit = intersectRect(roundOutRect(live.rect), clip);
  if (!hit) return;
  const block: PixelBlock = {
    data: new Uint8ClampedArray(hit.width * hit.height * 4),
    width: hit.width,
    height: hit.height,
  };
  if (live.erase) {
    const layerHit = intersectRect(layerRect(layer), hit);
    if (layerHit) {
      const orig = readPixels(layer.surface, {
        x: layerHit.x - layer.x,
        y: layerHit.y - layer.y,
        width: layerHit.width,
        height: layerHit.height,
      });
      stampSprite(block, hit, orig, layerHit);
      eraseSprite(block, hit, live.source, live.sourceRect);
    }
  }
  stampAffine(block, hit, live.source, live.sourceRect, live.box);
  blendBlock(dest, block, hit.x - bounds.x, hit.y - bounds.y, layer.opacity);
}

function blendBlock(dest: Surface, img: PixelBlock, dx: number, dy: number, alpha: number): void {
  if (isSoftwareCanvas(dest)) {
    blendImageData(dest, img, dx, dy, alpha);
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
  img: PixelBlock,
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
