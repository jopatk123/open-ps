import { gaussianBlur } from './gaussianBlur';

/**
 * 反锐化遮罩：result = src + amount × (src − blur(src, radius))。
 * amount 为 1–500 的百分比。
 */
export function unsharpMask(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  amountPercent: number,
  radius: number,
  onProgress?: (value: number) => void,
): Uint8ClampedArray {
  const amount = Math.max(0, amountPercent) / 100;
  const blurred = gaussianBlur(src, width, height, radius, (v) => onProgress?.(v * 0.9));
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i++) {
    const s = src[i] ?? 0;
    const b = blurred[i] ?? 0;
    out[i] = s + amount * (s - b);
  }
  onProgress?.(1);
  return out;
}
