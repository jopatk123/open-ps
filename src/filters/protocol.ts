import type { ColorAdjustOp } from './colorAdjust';

export type FilterRequest =
  | {
      type: 'floodFill';
      jobId: number;
      width: number;
      height: number;
      pixels: ArrayBuffer;
      x: number;
      y: number;
      tolerance: number;
      contiguous: boolean;
    }
  | {
      type: 'gaussianBlur';
      jobId: number;
      width: number;
      height: number;
      pixels: ArrayBuffer;
      radius: number;
    }
  | {
      type: 'unsharpMask';
      jobId: number;
      width: number;
      height: number;
      pixels: ArrayBuffer;
      amount: number;
      radius: number;
    }
  | {
      type: 'colorAdjust';
      jobId: number;
      width: number;
      height: number;
      pixels: ArrayBuffer;
      op: ColorAdjustOp;
    };

export type FilterResponse =
  | { type: 'progress'; jobId: number; value: number }
  | { type: 'done'; jobId: number; pixels?: ArrayBuffer; mask?: ArrayBuffer }
  | { type: 'error'; jobId: number; message: string };
