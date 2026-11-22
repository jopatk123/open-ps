import { handleFilterRequest } from './dispatch';
import type { FilterRequest, FilterResponse } from './protocol';

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<FilterRequest>) => void) | null;
  postMessage(message: FilterResponse, transfer?: Transferable[]): void;
};

worker.onmessage = (event: MessageEvent<FilterRequest>) => {
  const request = event.data;
  const result = handleFilterRequest(request, (value) => {
    const progress: FilterResponse = { type: 'progress', jobId: request.jobId, value };
    worker.postMessage(progress);
  });
  const transfer: Transferable[] = [];
  if (result.type === 'done') {
    if (result.mask) transfer.push(result.mask);
    if (result.pixels) transfer.push(result.pixels);
  }
  worker.postMessage(result, transfer);
};
