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
  worker = new Worker(new URL('./filters.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<FilterResponse>) => {
    const msg = event.data;
    if (msg.type === 'progress') return;
    const job = pending.get(msg.jobId);
    if (!job) return;
    pending.delete(msg.jobId);
    if (msg.type === 'error') job.reject(new Error(msg.message));
    else job.resolve(new Uint8Array(msg.mask ?? new ArrayBuffer(0)));
  };
  worker.onerror = (event) => {
    const err = new Error(event.message || '滤镜 Worker 失败');
    failAll(err);
    resetWorker();
  };
  return worker;
}

function failAll(err: Error): void {
  for (const job of pending.values()) job.reject(err);
  pending.clear();
}

function resetWorker(): void {
  worker?.terminate();
  worker = null;
}

export function cancelFilterJobs(): void {
  if (!worker && pending.size === 0) return;
  failAll(new Error('cancelled'));
  resetWorker();
}

function floodFillOnWorker(input: FloodFillInput): Promise<Uint8Array> {
  const pixels = copyBuffer(input.data);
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
    pending.set(jobId, { resolve, reject });
    getWorker().postMessage(request, [pixels]);
  });
}

function copyBuffer(data: Uint8ClampedArray | Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

/** 小图同步；大图且浏览器可用 Worker 时 offload。 */
export function runFloodFill(input: FloodFillInput): Uint8Array | Promise<Uint8Array> {
  const count = input.width * input.height;
  if (!shouldOffloadFloodFill(count) || !inBrowserCanvas()) return floodFillMask(input);
  return floodFillOnWorker(input);
}
