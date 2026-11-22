export type CafRequest = {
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
