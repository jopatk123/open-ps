import { contentAwareFill } from './fill';
import type { CafRequest, CafResponse } from './protocol';

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<CafRequest>) => void) | null;
  postMessage(message: CafResponse, transfer?: Transferable[]): void;
};

worker.onmessage = ({ data: { seed, width, height, pixels, mask } }) => {
  try {
    const result = contentAwareFill(
      { width, height, pixels: new Uint8ClampedArray(pixels), mask: new Uint8Array(mask) },
      (value) => worker.postMessage({ type: 'progress', value }),
      undefined,
      seed,
    );
    if (result) worker.postMessage({ type: 'done', pixels: result.buffer }, [result.buffer]);
    else worker.postMessage({ type: 'unavailable' });
  } catch {
    worker.postMessage({ type: 'error' });
  }
};
