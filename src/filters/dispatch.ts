import { floodFillMask } from './floodFill';
import type { FilterRequest, FilterResponse } from './protocol';

export function handleFilterRequest(
  request: FilterRequest,
  onProgress?: (value: number) => void,
): FilterResponse {
  try {
    const pixels = new Uint8ClampedArray(request.pixels);
    const expected = request.width * request.height * 4;
    if (pixels.length !== expected) {
      return { type: 'error', jobId: request.jobId, message: '像素缓冲尺寸不匹配' };
    }
    const mask = floodFillMask(
      {
        data: pixels,
        width: request.width,
        height: request.height,
        x: request.x,
        y: request.y,
        tolerance: request.tolerance,
        contiguous: request.contiguous,
      },
      onProgress,
    );
    return { type: 'done', jobId: request.jobId, mask: mask.buffer as ArrayBuffer };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { type: 'error', jobId: request.jobId, message };
  }
}
