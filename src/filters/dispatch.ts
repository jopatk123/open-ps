import { colorAdjust } from './colorAdjust';
import { floodFillRegion } from './floodFill';
import { gaussianBlur } from './gaussianBlur';
import type { FilterRequest, FilterResponse } from './protocol';
import { unsharpMask } from './unsharpMask';

function bufferOf(data: Uint8Array | Uint8ClampedArray): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

function asPixels(request: FilterRequest): Uint8ClampedArray | FilterResponse {
  const pixels = new Uint8ClampedArray(request.pixels);
  const expected = request.width * request.height * 4;
  if (pixels.length !== expected) {
    return { type: 'error', jobId: request.jobId, message: '像素缓冲尺寸不匹配' };
  }
  return pixels;
}

export function handleFilterRequest(
  request: FilterRequest,
  onProgress?: (value: number) => void,
): FilterResponse {
  try {
    if (request.type === 'floodFill') {
      const pixels = asPixels(request);
      if (!(pixels instanceof Uint8ClampedArray)) return pixels;
      const { mask, bounds } = floodFillRegion(
        {
          data: pixels,
          ...request,
        },
        onProgress,
      );
      return { type: 'done', jobId: request.jobId, mask: mask.buffer as ArrayBuffer, bounds };
    }
    const pixels = asPixels(request);
    if (!(pixels instanceof Uint8ClampedArray)) return pixels;
    const out =
      request.type === 'gaussianBlur'
        ? gaussianBlur(pixels, request.width, request.height, request.radius, onProgress)
        : request.type === 'unsharpMask'
          ? unsharpMask(
              pixels,
              request.width,
              request.height,
              request.amount,
              request.radius,
              onProgress,
            )
          : colorAdjust(pixels, request.width, request.height, request.op, onProgress);
    return { type: 'done', jobId: request.jobId, pixels: bufferOf(out) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { type: 'error', jobId: request.jobId, message };
  }
}
