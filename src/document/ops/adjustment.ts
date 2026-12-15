import { compileAdjustment, neutral, tables, applyTables } from '../../lib/adjustments/apply';
import type { Rect } from '../../lib/geometry';
import type { Layer } from '../Layer';
import type { PixelBlock } from '../surface';
import { blendPixel } from './blendModes';
import type { LivePaint } from './compositeLayers';
import { blendMaskValue, layerMaskAt } from './layerMask';

type Pass = (block: PixelBlock, rect: Rect) => void;

// 全强度、正常混合且没有蒙版的相邻查找表可合为一次遍历，保留每一步 8 位取整。
export function adjustmentPasses(
  layers: Layer[],
  liveFor: (layer: Layer) => LivePaint | undefined,
) {
  const passes: Pass[] = [];
  let pending: ReturnType<typeof tables> = null;
  function flush() {
    const lut = pending;
    if (lut) passes.push((block) => applyTables(block.data, lut));
    pending = null;
  }
  for (const layer of layers) {
    const a = layer.adjustment!,
      live = liveFor(layer);
    if (neutral(a) || live?.type === 'hideLayer') continue;
    const full =
      live?.type !== 'maskBrush' &&
      !layer.mask &&
      layer.opacity === 1 &&
      layer.blendMode === 'normal';
    const next = full ? tables(a) : null;
    if (next) {
      pending = pending ? pending.map((channel, i) => channel.map((x) => next[i]![x]!)) : next;
      continue;
    }
    flush();
    passes.push(adjustmentPass(layer, full, live));
  }
  flush();
  return passes;
}
function adjustmentPass(layer: Layer, full: boolean, live?: LivePaint): Pass {
  const apply = compileAdjustment(layer.adjustment!);
  const ox = layer.x + (live?.type === 'moveLayer' ? live.offset.x : 0);
  const oy = layer.y + (live?.type === 'moveLayer' ? live.offset.y : 0);
  return (block: PixelBlock, rect: Rect) => {
    const { data, width } = block;
    const result = apply(data);
    if (full) {
      data.set(result);
      return;
    }
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3]!;
      if (!alpha) continue;
      const x = rect.x + ((i / 4) % width),
        y = rect.y + Math.floor(i / 4 / width);
      let mask = layerMaskAt(layer, x - ox, y - oy);
      if (live?.type === 'maskBrush') {
        const cx = x - live.coverageRect.x,
          cy = y - live.coverageRect.y;
        if (cx >= 0 && cx < live.coverageRect.width && cy >= 0 && cy < live.coverageRect.height)
          mask = blendMaskValue(
            mask,
            live.coverage[cy * live.coverageRect.width + cx]!,
            live.hide ? 0 : 255,
            live.opacity,
          );
      }
      const weight = (layer.opacity * mask) / 255;
      if (!weight) continue;
      // 调整只改变颜色。以不透明 RGB 参与混合，再恢复原 alpha。
      data[i + 3] = result[i + 3] = 255;
      blendPixel(data, i, result, i, weight, layer.blendMode);
      data[i + 3] = alpha;
    }
  };
}
