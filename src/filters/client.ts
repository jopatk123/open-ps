import { colorAdjust, type ColorAdjustOp } from './colorAdjust';
import {
  floodFillRegion,
  shouldOffloadFloodFill,
  type FloodResult,
  type FloodFillInput,
} from './floodFill';
import { gaussianBlur } from './gaussianBlur';
import type { FilterRequest, FilterResponse } from './protocol';
import { unsharpMask } from './unsharpMask';

export type FilterPixelsInput = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

type JobOk = { pixels?: Uint8ClampedArray; mask?: Uint8Array; bounds?: FloodResult['bounds'] };

let worker: Worker | null = null;
let nextJob = 1;
const pending = new Map<
  number,
  {
    resolve: (value: JobOk) => void;
    reject: (err: Error) => void;
    onProgress?: (value: number) => void;
  }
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
    const job = pending.get(msg.jobId);
    if (!job) return;
    if (msg.type === 'progress') {
      job.onProgress?.(msg.value);
      return;
    }
    pending.delete(msg.jobId);
    if (msg.type === 'error') job.reject(new Error(msg.message));
    else {
      job.resolve({
        pixels: msg.pixels ? new Uint8ClampedArray(msg.pixels) : undefined,
        bounds: msg.bounds,
        mask: msg.mask ? new Uint8Array(msg.mask) : undefined,
      });
    }
  };
  instance.onerror = (event) => {
    if (worker !== instance) return;
    failAll(new Error(event.message || '滤镜 Worker 失败'));
    resetWorker();
  };
  worker = instance;
  return instance;
}

function failAll(err: Error): void {
  const jobs = [...pending.values()];
  pending.clear();
  for (const job of jobs) job.reject(err);
}

function resetWorker(): void {
  worker?.terminate();
  worker = null;
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function runOnWorker(
  request: FilterRequest,
  transfer: Transferable[],
  signal: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<JobOk> {
  const jobId = request.jobId;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cleanup = () => {
      pending.delete(jobId);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      signal.removeEventListener('abort', abort);
      failAll(signal.reason instanceof Error ? signal.reason : abortError());
      resetWorker();
    };
    pending.set(jobId, {
      resolve: (value) => {
        cleanup();
        resolve(value);
      },
      reject: (error) => {
        cleanup();
        reject(error);
      },
      onProgress,
    });
    signal.addEventListener('abort', abort, { once: true });
    try {
      getWorker().postMessage(request, transfer);
    } catch (error) {
      cleanup();
      if (pending.size === 0) resetWorker();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

function copyBuffer(data: Uint8ClampedArray): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

type FloodFillSnapshot = FloodFillInput & { data: Uint8ClampedArray<ArrayBuffer> };

function floodFillOnWorker(input: FloodFillSnapshot, signal: AbortSignal): Promise<FloodResult> {
  const pixels = input.data.buffer;
  const request: FilterRequest = {
    type: 'floodFill',
    jobId: nextJob++,
    width: input.width,
    height: input.height,
    pixels,
    x: input.x,
    y: input.y,
    tolerance: input.tolerance,
    contiguous: input.contiguous,
    selection: input.selection,
    antiAlias: input.antiAlias,
    expand: input.expand,
  };
  return runOnWorker(
    request,
    input.selection ? [pixels, input.selection.buffer] : [pixels],
    signal,
  ).then(({ mask, bounds }) => {
    if (!mask || bounds === undefined) throw new Error('填充结果不完整');
    return { mask, bounds };
  });
}

/** 小图同步；大图把 readPixels 刚生成的完整缓冲区转移给 Worker。 */
export function runFloodFill(
  input: FloodFillSnapshot,
  signal: AbortSignal,
): FloodResult | Promise<FloodResult> {
  const count = input.width * input.height;
  const passes = 1 + (input.expand ?? 0) + Number(!!input.antiAlias) + Number(!!input.selection);
  if (!shouldOffloadFloodFill(count * passes) || !inBrowserCanvas()) return floodFillRegion(input);
  return floodFillOnWorker(input, signal);
}

export function runGaussianBlur(
  input: FilterPixelsInput,
  radius: number,
  signal: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<Uint8ClampedArray> {
  if (!inBrowserCanvas()) {
    return Promise.resolve(gaussianBlur(input.data, input.width, input.height, radius, onProgress));
  }
  const pixels = copyBuffer(input.data);
  const request: FilterRequest = {
    type: 'gaussianBlur',
    jobId: nextJob++,
    width: input.width,
    height: input.height,
    pixels,
    radius,
  };
  return runOnWorker(request, [pixels], signal, onProgress).then(
    (result) => result.pixels ?? new Uint8ClampedArray(),
  );
}

export function runUnsharpMask(
  input: FilterPixelsInput,
  amount: number,
  radius: number,
  signal: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<Uint8ClampedArray> {
  if (!inBrowserCanvas()) {
    return Promise.resolve(
      unsharpMask(input.data, input.width, input.height, amount, radius, onProgress),
    );
  }
  const pixels = copyBuffer(input.data);
  const request: FilterRequest = {
    type: 'unsharpMask',
    jobId: nextJob++,
    width: input.width,
    height: input.height,
    pixels,
    amount,
    radius,
  };
  return runOnWorker(request, [pixels], signal, onProgress).then(
    (result) => result.pixels ?? new Uint8ClampedArray(),
  );
}

export function runColorAdjust(
  input: FilterPixelsInput,
  op: ColorAdjustOp,
  signal: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<Uint8ClampedArray> {
  if (!inBrowserCanvas()) {
    return Promise.resolve(colorAdjust(input.data, input.width, input.height, op, onProgress));
  }
  const pixels = copyBuffer(input.data);
  const request: FilterRequest = {
    type: 'colorAdjust',
    jobId: nextJob++,
    width: input.width,
    height: input.height,
    pixels,
    op,
  };
  return runOnWorker(request, [pixels], signal, onProgress).then(
    (result) => result.pixels ?? new Uint8ClampedArray(),
  );
}
