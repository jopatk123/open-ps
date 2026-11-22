import type { Viewport } from '../canvas/Viewport';
import { PixelPatchCommand } from '../document/history/commands/PixelPatchCommand';
import type { Document } from '../document/Document';
import type { Layer } from '../document/Layer';
import {
  cloneSurface,
  readPixels,
  writePixels,
  type PixelBlock,
  type Surface,
} from '../document/surface';
import { intersectRect, roundOutRect, type Rect } from '../lib/geometry';
import { filterReadRect, filterTargetRect, localRect, mixFilterPatch } from '../filters/apply';
import { runGaussianBlur, runUnsharpMask } from '../filters/client';
import { clampAmount, clampGaussianRadius, clampSharpenRadius } from '../filters/params';

export {
  clampAmount,
  clampGaussianRadius,
  clampSharpenRadius,
  GAUSSIAN_RADIUS,
  SHARPEN_AMOUNT,
  SHARPEN_RADIUS,
} from '../filters/params';

export type FilterParams =
  { kind: 'gaussianBlur'; radius: number } | { kind: 'sharpen'; amount: number; radius: number };

export class FilterSession {
  readonly doc: Document;
  readonly layer: Layer;
  readonly #backup: Surface;
  #abort: AbortController | null = null;
  #dirty: Rect | null = null;

  constructor(doc: Document, layer: Layer) {
    this.doc = doc;
    this.layer = layer;
    this.#backup = cloneSurface(layer.surface);
  }

  dispose(): void {
    this.cancelPending();
    this.#restore();
  }

  cancelPending(): void {
    this.#abort?.abort();
    this.#abort = null;
  }

  #restore(): void {
    if (!this.#dirty) return;
    const local = localRect(this.#dirty, this.layer);
    writePixels(this.layer.surface, readPixels(this.#backup, local), local.x, local.y);
    this.doc.notifyPixels(this.layer.id, this.#dirty);
    this.#dirty = null;
  }

  async preview(
    params: FilterParams,
    viewport: Viewport | undefined,
    onProgress?: (value: number) => void,
  ): Promise<void> {
    this.cancelPending();
    const writeRect = this.#writeRect(viewport);
    if (!writeRect) {
      this.#restore();
      return;
    }
    const signal = this.#startJob();
    const patch = await this.#compute(params, writeRect, signal, onProgress);
    if (signal.aborted) return;
    this.#restore();
    if (!patch) return;
    const local = localRect(writeRect, this.layer);
    writePixels(this.layer.surface, patch, local.x, local.y);
    this.#dirty = writeRect;
    this.doc.notifyPixels(this.layer.id, writeRect);
  }

  async commit(
    params: FilterParams,
    label: string,
    onProgress?: (value: number) => void,
  ): Promise<boolean> {
    const writeRect = this.#writeRect();
    if (!writeRect) {
      this.dispose();
      return true;
    }
    this.cancelPending();
    const signal = this.#startJob();
    const patch = await this.#compute(params, writeRect, signal, onProgress);
    if (signal.aborted) return false;
    this.#restore();
    if (!patch) return true;
    const local = localRect(writeRect, this.layer);
    const before = readPixels(this.layer.surface, local);
    this.doc.execute(
      new PixelPatchCommand({
        layerId: this.layer.id,
        rect: writeRect,
        before,
        after: patch,
        label,
        text: this.layer.text ? { ...this.layer.text } : undefined,
      }),
    );
    return true;
  }

  #writeRect(viewport?: Viewport): Rect | null {
    const target = filterTargetRect(this.layer, this.doc.selection);
    if (!target) return null;
    if (!viewport) return target;
    const vis = viewport.visibleDocRect();
    return vis ? intersectRect(target, roundOutRect(vis)) : null;
  }

  #startJob(): AbortSignal {
    const controller = new AbortController();
    this.#abort = controller;
    return controller.signal;
  }

  async #compute(
    params: FilterParams,
    writeRect: Rect,
    signal: AbortSignal,
    onProgress?: (value: number) => void,
  ): Promise<PixelBlock | null> {
    const radius =
      params.kind === 'gaussianBlur'
        ? clampGaussianRadius(params.radius)
        : clampSharpenRadius(params.radius);
    const readRect = filterReadRect(writeRect, this.layer, radius);
    if (!readRect) return null;
    const local = localRect(readRect, this.layer);
    const original = readPixels(this.#backup, local);
    try {
      const filtered =
        params.kind === 'gaussianBlur'
          ? await runGaussianBlur(original, radius, signal, onProgress)
          : await runUnsharpMask(original, clampAmount(params.amount), radius, signal, onProgress);
      if (signal.aborted) return null;
      const block: PixelBlock = {
        data: new Uint8ClampedArray(filtered),
        width: readRect.width,
        height: readRect.height,
      };
      return mixFilterPatch(original, block, readRect, writeRect, this.doc.selection);
    } catch (err) {
      if (signal.aborted) return null;
      throw err;
    }
  }
}
