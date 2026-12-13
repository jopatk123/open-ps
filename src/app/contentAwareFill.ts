import { runContentAwareFill } from '../caf/client';
import { layerRect } from '../document/ops/floatPixels';
import { layerMaskAt } from '../document/ops/layerMask';
import { mixPremul } from '../document/ops/pixelMix';
import type { Layer } from '../document/Layer';
import type { Selection } from '../document/Selection';
import { readPixels, type PixelBlock } from '../document/surface';
import { expandRect, intersectRect, type Rect } from '../lib/geometry';

export type FillPatch = { rect: Rect; before: PixelBlock; after: PixelBlock };

export async function prepareContentAwareFill(
  layer: Layer,
  selection: Selection,
  signal: AbortSignal,
  onProgress: (value: number) => void,
  options: { newLayer?: boolean; seed?: number } = {},
): Promise<FillPatch | 'no-source' | null> {
  const bounds = layerRect(layer);
  const target = intersectRect(selection.bounds, bounds);
  if (!target) return null;
  const margin = Math.min(512, Math.max(64, Math.ceil(Math.max(target.width, target.height) / 2)));
  const readRect = intersectRect(expandRect(target, margin), bounds)!;
  const mask = new Uint8Array(readRect.width * readRect.height);
  let left = target.x + target.width;
  let right = target.x;
  let top = target.y + target.height;
  let bottom = target.y;
  let count = 0;
  const offsetX = target.x - readRect.x;
  const offsetY = target.y - readRect.y;
  for (let y = 0; y < target.height; y++) {
    const selectionRow = (target.y + y) * selection.width + target.x;
    const readRow = (offsetY + y) * readRect.width + offsetX;
    for (let x = 0; x < target.width; x++) {
      if (!selection.mask[selectionRow + x]) continue;
      mask[readRow + x] = 1;
      left = Math.min(left, target.x + x);
      right = Math.max(right, target.x + x);
      top = Math.min(top, target.y + y);
      bottom = Math.max(bottom, target.y + y);
      count++;
    }
  }
  if (!count) return null;
  if (count === mask.length) return 'no-source';

  const source = readPixels(layer.surface, {
    ...readRect,
    x: readRect.x - layer.x,
    y: readRect.y - layer.y,
  });
  const result = await runContentAwareFill(
    { width: readRect.width, height: readRect.height, mask, pixels: source.data },
    signal,
    onProgress,
    options.seed,
  );
  signal.throwIfAborted();
  if (!result) return 'no-source';
  if (result.length !== readRect.width * readRect.height * 4) {
    throw new Error('智能填充返回了无效的像素块');
  }
  const rect = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
  const before = readPixels(layer.surface, { ...rect, x: rect.x - layer.x, y: rect.y - layer.y });
  const data = new Uint8ClampedArray(before.data.length);
  let changed = false;
  for (let y = 0; y < rect.height; y++) {
    const start = ((rect.y - readRect.y + y) * readRect.width + rect.x - readRect.x) * 4;
    const offset = y * rect.width * 4;
    for (let x = 0; x < rect.width; x++) {
      const di = offset + x * 4;
      const si = start + x * 4;
      const t = selection.valueAt(rect.x + x, rect.y + y) / 255;
      if (options.newLayer) {
        if (!t) continue;
        const alpha =
          (result[si + 3]! *
            t *
            layer.opacity *
            layerMaskAt(layer, rect.x + x - layer.x, rect.y + y - layer.y)) /
          255;
        data[di] = result[si]!;
        data[di + 1] = result[si + 1]!;
        data[di + 2] = result[si + 2]!;
        data[di + 3] = Math.round(alpha);
        changed ||= data[di + 3] !== 0;
        continue;
      }
      mixPremul(data, di, before.data, di, result, si, t);
      if (
        !changed &&
        (data[di] !== before.data[di] ||
          data[di + 1] !== before.data[di + 1] ||
          data[di + 2] !== before.data[di + 2] ||
          data[di + 3] !== before.data[di + 3])
      ) {
        changed = true;
      }
    }
  }
  return changed ? { rect, before, after: { width: rect.width, height: rect.height, data } } : null;
}
