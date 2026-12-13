export type CafRequest = {
  seed?: number;
  width: number;
  height: number;
  pixels: ArrayBuffer;
  mask: ArrayBuffer;
};

export type CafResponse =
  | { type: 'progress'; value: number }
  | { type: 'done'; pixels: ArrayBuffer }
  | { type: 'unavailable' }
  | { type: 'error' };
