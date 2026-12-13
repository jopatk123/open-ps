import type { FillImage } from './pyramid';
import type { CafRequest, CafResponse } from './protocol';

function copyBuffer(data: Uint8Array | Uint8ClampedArray): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

export async function runContentAwareFill(
  { width, height, pixels, mask }: FillImage,
  signal: AbortSignal,
  onProgress: (value: number) => void,
  seed?: number,
): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./caf.worker.ts', import.meta.url), { type: 'module' });
  const request: CafRequest = {
    seed,
    width,
    height,
    pixels: copyBuffer(pixels),
    mask: copyBuffer(mask),
  };
  let abort: () => void = () => {};
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      const fail = () => reject(new Error('智能填充 Worker 执行失败'));
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<CafResponse>) => {
        if (data.type === 'progress') onProgress(data.value);
        else if (data.type === 'done') resolve(new Uint8ClampedArray(data.pixels));
        else if (data.type === 'unavailable') resolve(null);
        else fail();
      };
      worker.postMessage(request, [request.pixels, request.mask]);
    });
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
