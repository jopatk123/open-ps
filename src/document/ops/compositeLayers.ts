import { adjustmentPass } from './adjustment';
import type { RGBA } from '../../lib/color';
import { intersectRect, roundOutRect, type Point, type Rect } from '../../lib/geometry';
import type { LayerId } from '../../lib/id';
import type { Layer } from '../Layer';
import type { GroupRef } from './layerGroups';
import type { Selection } from '../Selection';
import {
  clearRect,
  createSurface,
  get2d,
  isSoftwareCanvas,
  readPixels,
  writePixels,
  type PixelBlock,
  type Surface,
} from '../surface';
import { blendCloneCoverage, blendCoverage } from './blendCoverage';
import {
  type BlendMode,
  blendImageData,
  needsSoftwareBlend,
  resolveBlendMode,
  toCanvasCompositeOp,
} from './blendModes';
import type { TransformBox } from '../../lib/affine';
import { stampAffine } from './affineSample';
import { fadeBySelection, layerRect, stampSprite } from './floatPixels';
import { applyMaskToPixelBlock, blendMaskValue, layerMaskAt, warpedMask } from './layerMask';
import { fadePixelAlpha } from './pixelMix';

const FALLBACK_BLOCK_PIXELS = 1024 * 1024;

/** 文档图层在指针操作期间的临时预览。 */
export interface TilePreview {
  patches(): Iterable<{ key: object; revision: number; paint: LivePaint }>;
}
export type LivePaint = { tiles?: TilePreview } & (
  | {
      type: 'brush';
      erase?: boolean;
      mode?: BlendMode;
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
      selection: Selection;
    }
  | {
      type: 'moveLayer';
      layerId: LayerId;
      extraLayerIds?: readonly LayerId[];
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
      selection: Selection | null;
    }
  | {
      type: 'maskBrush';
      layerId: LayerId;
      rect: Rect;
      coverageRect: Rect;
      coverage: Uint8Array;
      hide: boolean;
      opacity: number;
    }
);

export function compositeLayers(
  layers: readonly Layer[],
  dest: Surface,
  dirty: Rect,
  opts: { originX?: number; originY?: number; live?: LivePaint; groups?: readonly GroupRef[] } = {},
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
  const hiddenMembers = new Set(
    opts.groups?.flatMap((group) => (group.visible === false ? group.memberIds : [])),
  );

  const visible = (l: Layer) => l.visible && l.opacity > 0 && !hiddenMembers.has(l.id);
  const live = (l: Layer) => liveForLayer(l.id, opts.live);
  const pass = (l: Layer) => (visible(l) ? adjustmentPass(l, live(l)) : null);
  // 剪贴层先在基底上调色，再按基底原有模式与背景混合。隐藏基底不能让剪贴层落到下一层。
  for (let i = 0; i < layers.length;) {
    const layer = layers[i++]!;
    const clipped = !!layer.adjustment?.clipped;
    if (clipped) continue;
    const base = layer.adjustment ? null : layer;
    const passes = [];
    if (!base) {
      const fn = pass(layer);
      if (fn) passes.push(fn);
    }
    while (
      i < layers.length &&
      layers[i]!.adjustment &&
      !!layers[i]!.adjustment!.clipped === !!base
    ) {
      const fn = pass(layers[i++]!);
      if (fn) passes.push(fn);
    }
    if (base && !visible(base)) continue;
    if (!passes.length) {
      if (base) drawLayer(dest, base, clip, destBounds, live(base));
      continue;
    }
    const rows = Math.max(1, Math.floor(FALLBACK_BLOCK_PIXELS / clip.width));
    const isolated = base
      ? Object.assign(Object.create(base) as Layer, { opacity: 1, blendMode: 'normal' as const })
      : null;
    for (let y = clip.y; y < clip.y + clip.height; y += rows) {
      const part = { ...clip, y, height: Math.min(rows, clip.y + clip.height - y) };
      const local = { ...part, x: part.x - originX, y: y - originY };
      const surface = isolated ? createSurface(part.width, part.height) : dest;
      if (isolated) drawLayer(surface, isolated, part, part, live(isolated));
      const block = readPixels(surface, isolated ? { ...part, x: 0, y: 0 } : local);
      for (const adjust of passes) adjust(block, part);
      if (base) blendBlock(dest, block, local.x, local.y, base);
      else writePixels(dest, block, local.x, local.y);
    }
  }
}

function liveForLayer(layerId: LayerId, live?: LivePaint): LivePaint | undefined {
  if (!live) return undefined;
  if (live.layerId === layerId) return live;
  if (live.type === 'moveLayer' && live.extraLayerIds?.includes(layerId)) return live;
  return undefined;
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
  const software = isSoftwareCanvas(dest);
  const fallback = !software && needsSoftwareBlend(resolveBlendMode(layer.blendMode));
  const masked = !!layer.mask || live?.type === 'maskBrush';
  if ((live && live.type !== 'moveLayer') || software || fallback || masked) {
    const rows =
      fallback || masked ? Math.max(1, Math.floor(FALLBACK_BLOCK_PIXELS / hit.width)) : hit.height;
    const bottom = hit.y + hit.height;
    for (let y = hit.y; y < bottom; y += rows) {
      const part = { x: hit.x, y, width: hit.width, height: Math.min(rows, bottom - y) };
      drawLayerBlock(dest, layer, part, rect, bounds, live);
    }
    return;
  }
  const ctx = get2d(dest) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x - bounds.x, clip.y - bounds.y, clip.width, clip.height);
  ctx.clip();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode);
  ctx.drawImage(layer.surface as CanvasImageSource, rect.x - bounds.x, rect.y - bounds.y);
  ctx.restore();
}

function drawLayerBlock(
  dest: Surface,
  layer: Layer,
  hit: Rect,
  rect: Rect,
  bounds: Rect,
  live?: LivePaint,
): void {
  const block = readPixels(layer.surface, {
    x: hit.x - rect.x,
    y: hit.y - rect.y,
    width: hit.width,
    height: hit.height,
  });
  if (live?.type === 'brush') {
    blendCoverage(
      block,
      hit,
      live.coverage,
      live.coverageRect,
      live.color,
      live.opacity,
      live.erase,
      live.mode,
    );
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
    fadeBySelection(block, hit, live.selection);
    stampSprite(block, hit, live.pixels, live.to);
  }
  if (live?.type === 'maskBrush') {
    applyMaskBrush(block, layer, hit, live);
  } else {
    applyMaskToPixelBlock(
      block,
      layer.mask,
      layer.surface.width,
      layer.surface.height,
      hit.x - rect.x,
      hit.y - rect.y,
    );
  }
  blendBlock(dest, block, hit.x - bounds.x, hit.y - bounds.y, layer);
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
  if (live.selection) {
    const layerHit = intersectRect(layerRect(layer), hit);
    if (layerHit) {
      const orig = readPixels(layer.surface, {
        x: layerHit.x - layer.x,
        y: layerHit.y - layer.y,
        width: layerHit.width,
        height: layerHit.height,
      });
      stampSprite(block, hit, orig, layerHit);
      fadeBySelection(block, hit, live.selection);
    }
  }
  stampAffine(block, hit, live.source, live.sourceRect, live.box);
  if (layer.mask && live.selection) {
    applyMaskToPixelBlock(
      block,
      layer.mask,
      layer.surface.width,
      layer.surface.height,
      hit.x - layer.x,
      hit.y - layer.y,
      255,
    );
  } else if (layer.mask) {
    const warped = warpedMask(layer, live.box, hit);
    applyMaskToPixelBlock(block, warped, hit.width, hit.height, 0, 0);
  }
  blendBlock(dest, block, hit.x - bounds.x, hit.y - bounds.y, layer);
}

function applyMaskBrush(
  block: PixelBlock,
  layer: Layer,
  destRect: Rect,
  live: Extract<LivePaint, { type: 'maskBrush' }>,
): void {
  const target = live.hide ? 0 : 255;
  const opacity = Math.max(0, Math.min(1, live.opacity));
  for (let y = 0; y < block.height; y++) {
    const docY = destRect.y + y;
    const cy = docY - live.coverageRect.y;
    for (let x = 0; x < block.width; x++) {
      const docX = destRect.x + x;
      let m = layerMaskAt(layer, docX - layer.x, docY - layer.y);
      const cx = docX - live.coverageRect.x;
      if (cx >= 0 && cy >= 0 && cx < live.coverageRect.width && cy < live.coverageRect.height) {
        const coverage = live.coverage[cy * live.coverageRect.width + cx] ?? 0;
        m = blendMaskValue(m, coverage, target, opacity);
      }
      if (m < 255) fadePixelAlpha(block.data, (y * block.width + x) * 4, m / 255);
    }
  }
}

function blendBlock(dest: Surface, img: PixelBlock, dx: number, dy: number, layer: Layer): void {
  const alpha = layer.opacity;
  const mode = resolveBlendMode(layer.blendMode);
  if (isSoftwareCanvas(dest)) {
    blendImageData(dest, img, dx, dy, alpha, mode);
    return;
  }
  if (needsSoftwareBlend(mode)) {
    const pixels = readPixels(dest, { x: dx, y: dy, width: img.width, height: img.height });
    blendImageData(pixels, img, 0, 0, alpha, mode);
    writePixels(dest, pixels, dx, dy);
    return;
  }
  const tmp = createSurface(img.width, img.height);
  writePixels(tmp, img, 0, 0);
  const ctx = get2d(dest) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = toCanvasCompositeOp(mode);
  ctx.drawImage(tmp as CanvasImageSource, dx, dy);
  ctx.restore();
}
