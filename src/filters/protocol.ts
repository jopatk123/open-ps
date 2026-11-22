export type FilterRequest = {
  type: 'floodFill';
  jobId: number;
  width: number;
  height: number;
  pixels: ArrayBuffer;
  x: number;
  y: number;
  tolerance: number;
  contiguous: boolean;
};

export type FilterResponse =
  | { type: 'progress'; jobId: number; value: number }
  | { type: 'done'; jobId: number; pixels?: ArrayBuffer; mask?: ArrayBuffer }
  | { type: 'error'; jobId: number; message: string };
