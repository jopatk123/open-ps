import { floodFillMask, shouldOffloadFloodFill, type FloodFillInput } from './floodFill';
import type { FilterRequest, FilterResponse } from './protocol';

let worker: Worker | null = null;
let nextJob = 1;
const pending = new Map<
  number,
  { resolve: (mask: Uint8Array) => void; reject: (err: Error) => void }
>();

function inBrowserCanvas(): boolean {
  if (typeof window === 'undefined' || typeof Worker !== 'function') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  return true;
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('./filters.worker.ts', import.meta.url), { type: 'module' });
  instance.onmessage = (event: MessageEvent<FilterResponse>) => {
    if (worker !== instance) return;
    const msg = event.data;
    if (msg.type === 'progress') return;
    const job = pending.get(msg.jobId);
    if (!job) return;
    if (msg.type === 'error') job.reject(new Error(msg.message));
    else job.resolve(new Uint8Array(msg.mask ?? new ArrayBuffer(0)));
  };
  instance.onerror = (event) => {
    if (worker !== instance) return;
    const err = new Error(event.message || '滤镜 Worker 失败');
    failAll(err);
    resetWorker();
  };
  worker = instance;
  return instance;
}

function failAll(err: Error): void {
  for (const job of pending.values()) job.reject(err);
}

function resetWorker(): void {
  worker?.terminate();
  worker = null;
}

type FloodFillSnapshot = FloodFillInput & { data: Uint8ClampedArray<ArrayBuffer> };

function floodFillOnWorker(input: FloodFillSnapshot, signal: AbortSignal): Promise<Uint8Array> {
  const pixels = input.data.buffer;
  const jobId = nextJob++;
  const request: FilterRequest = {
    type: 'floodFill',
    jobId,
    width: input.width,
    height: input.height,
    pixels,
    x: input.x,
    y: input.y,
    tolerance: input.tolerance,
    contiguous: input.contiguous,
  };
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cleanup = () => {
      pending.delete(jobId);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      if (pending.size === 0) resetWorker();
      reject(signal.reason);
    };
    pending.set(jobId, {
      resolve: (mask) => {
        cleanup();
        resolve(mask);
      },
      reject: (error) => {
        cleanup();
        reject(error);
      },
    });
    signal.addEventListener('abort', abort, { once: true });
    try {
      getWorker().postMessage(request, [pixels]);
    } catch (error) {
      cleanup();
      if (pending.size === 0) resetWorker();
      reject(error);
    }
  });
}

/** 小图同步；大图把 readPixels 刚生成的完整缓冲区转移给 Worker。 */
export function runFloodFill(
  input: FloodFillSnapshot,
  signal: AbortSignal,
): Uint8Array | Promise<Uint8Array> {
  const count = input.width * input.height;
  if (!shouldOffloadFloodFill(count) || !inBrowserCanvas()) return floodFillMask(input);
  return floodFillOnWorker(input, signal);
}
