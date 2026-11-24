import { intersectRect, unionRect, type Rect } from '../../lib/geometry';
import type { Layer } from '../Layer';
import type { Selection } from '../Selection';
import { readPixels, type PixelBlock } from '../surface';
import { fadePixelAlpha } from './pixelMix';

function layerRect(layer: Layer): Rect {
  return {
    x: layer.x,
    y: layer.y,
    width: layer.surface.width,
    height: layer.surface.height,
  };
}

function cloneBlock(block: PixelBlock): PixelBlock {
  return { data: new Uint8ClampedArray(block.data), width: block.width, height: block.height };
}

/** 无选区时拷贝整层像素；有选区时只提取选中且不透明的像素。 */
export function extractLayerSprite(
  layer: Layer,
  selection: Selection | null,
): { rect: Rect; pixels: PixelBlock } | null {
  if (selection) return extractSelectionSprite(layer, selection);
  const rect = layerRect(layer);
  if (rect.width <= 0 || rect.height <= 0) return null;
  const pixels = readPixels(layer.surface, {
    x: 0,
    y: 0,
    width: layer.surface.width,
    height: layer.surface.height,
  });
  for (let i = 3; i < pixels.data.length; i += 4) {
    if ((pixels.data[i] ?? 0) > 0) return { rect, pixels };
  }
  return null;
}

export function extractSelectionSprite(
  layer: Layer,
  selection: Selection,
  bounds?: Rect,
): { rect: Rect; pixels: PixelBlock } | null {
  const hit = intersectRect(selection.bounds, layerRect(layer));
  if (!hit) return null;
  const rect = bounds ?? hit;
  const local = { ...rect, x: rect.x - layer.x, y: rect.y - layer.y };
  const pixels = readPixels(layer.surface, local);
  let any = false;
  for (let y = 0; y < rect.height; y++) {
    for (let x = 0; x < rect.width; x++) {
      const i = (y * rect.width + x) * 4;
      const m = selection.valueAt(rect.x + x, rect.y + y);
      if (m === 0) {
        pixels.data[i] = 0;
        pixels.data[i + 1] = 0;
        pixels.data[i + 2] = 0;
        pixels.data[i + 3] = 0;
        continue;
      }
      if (m < 255) {
        pixels.data[i + 3] = Math.round(((pixels.data[i + 3] ?? 0) * m) / 255);
      }
      if ((pixels.data[i + 3] ?? 0) > 0) any = true;
    }
  }
  if (!any) return null;
  return { rect, pixels };
}

export function stampSprite(
  dest: PixelBlock,
  destRect: Rect,
  sprite: PixelBlock,
  spriteRect: Rect,
): void {
  const hit = intersectRect(destRect, spriteRect);
  if (!hit) return;
  for (let y = 0; y < hit.height; y++) {
    for (let x = 0; x < hit.width; x++) {
      const si = ((hit.y - spriteRect.y + y) * sprite.width + (hit.x - spriteRect.x + x)) * 4;
      const di = ((hit.y - destRect.y + y) * dest.width + (hit.x - destRect.x + x)) * 4;
      const sa = (sprite.data[si + 3] ?? 0) / 255;
      if (sa <= 0) continue;
      const da = (dest.data[di + 3] ?? 0) / 255;
      const outA = sa + da * (1 - sa);
      dest.data[di] = Math.round(
        ((sprite.data[si] ?? 0) * sa + (dest.data[di] ?? 0) * da * (1 - sa)) / outA,
      );
      dest.data[di + 1] = Math.round(
        ((sprite.data[si + 1] ?? 0) * sa + (dest.data[di + 1] ?? 0) * da * (1 - sa)) / outA,
      );
      dest.data[di + 2] = Math.round(
        ((sprite.data[si + 2] ?? 0) * sa + (dest.data[di + 2] ?? 0) * da * (1 - sa)) / outA,
      );
      dest.data[di + 3] = Math.round(outA * 255);
    }
  }
}

export function eraseSprite(
  dest: PixelBlock,
  destRect: Rect,
  sprite: PixelBlock,
  spriteRect: Rect,
): void {
  const hit = intersectRect(destRect, spriteRect);
  if (!hit) return;
  for (let y = 0; y < hit.height; y++) {
    for (let x = 0; x < hit.width; x++) {
      const si = ((hit.y - spriteRect.y + y) * sprite.width + (hit.x - spriteRect.x + x)) * 4;
      const sa = (sprite.data[si + 3] ?? 0) / 255;
      if (sa <= 0) continue;
      const di = ((hit.y - destRect.y + y) * dest.width + (hit.x - destRect.x + x)) * 4;
      fadePixelAlpha(dest.data, di, 1 - sa);
    }
  }
}

export function fadeBySelection(dest: PixelBlock, destRect: Rect, selection: Selection): void {
  for (let y = 0; y < destRect.height; y++) {
    const docY = destRect.y + y;
    for (let x = 0; x < destRect.width; x++) {
      const t = selection.valueAt(destRect.x + x, docY) / 255;
      if (t <= 0) continue;
      fadePixelAlpha(dest.data, (y * dest.width + x) * 4, 1 - t);
    }
  }
}

export function moveUnionRect(layer: Layer, from: Rect, to: Rect): Rect | null {
  return intersectRect(unionRect(from, to), layerRect(layer));
}

export { cloneBlock, layerRect };
