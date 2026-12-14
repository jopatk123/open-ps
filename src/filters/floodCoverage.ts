import type { Rect } from '../lib/geometry';
import type { FloodFillInput, FloodResult } from './floodFill';

/** 仅过渡与命中区域相邻的边缘像素，半透明结果不参与连通性判断。 */
function soften(mask: Uint8Array, bounds: Rect, input: FloodFillInput, tol: number) {
  const { width: w, height: h, data, selection } = input;
  const seed = (Math.floor(input.y) * w + Math.floor(input.x)) * 4;
  const range = Math.min(64, 255 - tol);
  if (!range) return;
  for (let y = Math.max(0, bounds.y - 1); y < Math.min(h, bounds.y + bounds.height + 1); y++) {
    for (let x = Math.max(0, bounds.x - 1); x < Math.min(w, bounds.x + bounds.width + 1); x++) {
      const i = y * w + x;
      if (mask[i] || (selection && !selection[i])) continue;
      const west = x > 0 && mask[i - 1] === 255,
        east = x + 1 < w && mask[i + 1] === 255;
      const north = mask[i - w] === 255,
        south = mask[i + w] === 255;
      if (!west && !east && !north && !south) continue;
      // 两条正交边夹出的台阶补 1/8 像素，直线和单像素孔洞保持原样。
      const corner =
        west !== east && north !== south && mask[i + (west ? -1 : 1) + (north ? -w : w)] === 255;
      if (corner) mask[i] = 32;
      let difference = 0;
      for (let c = 0; c < 4; c++)
        difference = Math.max(difference, Math.abs(data[i * 4 + c]! - data[seed + c]!));
      if (difference > tol && difference < tol + range)
        mask[i] = Math.max(mask[i]!, Math.round(255 * (1 - (difference - tol) / range)));
    }
  }
}

export function finishCoverage(
  mask: Uint8Array,
  bounds: Rect,
  input: FloodFillInput,
  tol: number,
): FloodResult {
  const { width: w, height: h, selection } = input;
  const expand = Math.min(10, Math.max(0, Math.round(input.expand ?? 0)));
  const smooth = input.antiAlias && tol < 255;
  const margin = expand + Number(!!smooth);
  if (!margin && !selection) return { mask, bounds };
  if (smooth) soften(mask, bounds, input, tol);
  const left = Math.max(0, bounds.x - margin),
    top = Math.max(0, bounds.y - margin);
  const right = Math.min(w, bounds.x + bounds.width + margin),
    bottom = Math.min(h, bounds.y + bounds.height + margin);
  // 每轮只从上一轮向四邻扩展，遇到选区外的像素停止。
  if (expand) {
    let next: Uint8Array = new Uint8Array(mask.length);
    for (let step = 0; step < expand; step++) {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = y * w + x;
          if (selection && !selection[i]) continue;
          next[i] = Math.max(
            mask[i]!,
            x ? mask[i - 1]! : 0,
            x + 1 < w ? mask[i + 1]! : 0,
            mask[i - w] ?? 0,
            mask[i + w] ?? 0,
          );
        }
      }
      const prev = mask;
      mask = next;
      next = prev;
    }
  }
  // 羽化只在最后应用一次，避免边缘权重在扩展时重复衰减。
  if (selection) {
    for (let y = top; y < bottom; y++)
      for (let i = y * w + left; i < y * w + right; i++)
        mask[i] = Math.round((mask[i]! * selection[i]!) / 255);
  }
  return { mask, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}
