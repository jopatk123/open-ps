import { intersectRect, unionRect, type Rect } from '../../lib/geometry';
import type { Layer } from '../Layer';
import type { Selection } from '../Selection';
import { readPixels, writePixels, type PixelBlock } from '../surface';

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

export function extractSelectionSprite(
  layer: Layer,
  selection: Selection,
): { rect: Rect; pixels: PixelBlock } | null {
  const hit = intersectRect(selection.bounds, layerRect(layer));
  if (!hit) return null;
  const local = { x: hit.x - layer.x, y: hit.y - layer.y, width: hit.width, height: hit.height };
  const pixels = cloneBlock(readPixels(layer.surface, local));
  let any = false;
  for (let y = 0; y < hit.height; y++) {
    for (let x = 0; x < hit.width; x++) {
      const i = (y * hit.width + x) * 4;
      if (!selection.contains(hit.x + x, hit.y + y)) {
        pixels.data[i] = 0;
        pixels.data[i + 1] = 0;
        pixels.data[i + 2] = 0;
        pixels.data[i + 3] = 0;
        continue;
      }
      if ((pixels.data[i + 3] ?? 0) > 0) any = true;
    }
  }
  if (!any) return null;
  return { rect: hit, pixels };
}

export function punchSelection(layer: Layer, selection: Selection): Rect | null {
  const hit = intersectRect(selection.bounds, layerRect(layer));
  if (!hit) return null;
  const local = { x: hit.x - layer.x, y: hit.y - layer.y, width: hit.width, height: hit.height };
  const block = cloneBlock(readPixels(layer.surface, local));
  let changed = false;
  for (let y = 0; y < hit.height; y++) {
    for (let x = 0; x < hit.width; x++) {
      if (!selection.contains(hit.x + x, hit.y + y)) continue;
      const i = (y * hit.width + x) * 4;
      if ((block.data[i + 3] ?? 0) === 0) continue;
      block.data[i] = 0;
      block.data[i + 1] = 0;
      block.data[i + 2] = 0;
      block.data[i + 3] = 0;
      changed = true;
    }
  }
  if (!changed) return null;
  writePixels(layer.surface, block, local.x, local.y);
  return hit;
}

export function restoreRect(layer: Layer, rect: Rect, pixels: PixelBlock): void {
  writePixels(layer.surface, pixels, rect.x - layer.x, rect.y - layer.y);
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
      if ((sprite.data[si + 3] ?? 0) === 0) continue;
      const di = ((hit.y - destRect.y + y) * dest.width + (hit.x - destRect.x + x)) * 4;
      dest.data[di] = 0;
      dest.data[di + 1] = 0;
      dest.data[di + 2] = 0;
      dest.data[di + 3] = 0;
    }
  }
}

export function moveUnionRect(layer: Layer, from: Rect, to: Rect): Rect | null {
  return intersectRect(unionRect(from, to), layerRect(layer));
}

export { cloneBlock, layerRect };
