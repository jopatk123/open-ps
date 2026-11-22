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
import { intersectRect, type Rect } from '../lib/geometry';
import { filterReadRect, filterTargetRect, localRect, mixFilterPatch } from '../filters/apply';
import { isAbortError, runGaussianBlur, runUnsharpMask } from '../filters/client';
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
  #seq = 0;

  constructor(doc: Document, layer: Layer) {
    this.doc = doc;
    this.layer = layer;
    this.#backup = cloneSurface(layer.surface);
  }

  dispose(): void {
    this.#abort?.abort();
    this.#abort = null;
    this.restore();
  }

  restore(): void {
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
    const writeRect = this.#writeRect(viewport);
    if (!writeRect) {
      this.restore();
      return;
    }
    const result = await this.#compute(params, writeRect, onProgress);
    if (result.status !== 'ok' || !result.patch) {
      if (result.status === 'ok') this.restore();
      return;
    }
    this.restore();
    const local = localRect(writeRect, this.layer);
    writePixels(this.layer.surface, result.patch, local.x, local.y);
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
      return false;
    }
    const result = await this.#compute(params, writeRect, onProgress);
    if (result.status === 'aborted') return false;
    this.restore();
    if (!result.patch) {
      this.dispose();
      return true;
    }
    const local = localRect(writeRect, this.layer);
    const before = readPixels(this.layer.surface, local);
    this.doc.execute(
      new PixelPatchCommand({
        layerId: this.layer.id,
        rect: writeRect,
        before,
        after: result.patch,
        label,
        text: this.layer.text ? { ...this.layer.text } : undefined,
      }),
    );
    this.#abort = null;
    this.#dirty = null;
    return true;
  }

  #writeRect(viewport?: Viewport): Rect | null {
    const target = filterTargetRect(this.layer, this.doc.selection);
    if (!target) return null;
    if (!viewport) return target;
    const vis = viewport.visibleDocRect();
    return vis ? intersectRect(target, vis) : target;
  }

  async #compute(
    params: FilterParams,
    writeRect: Rect,
    onProgress?: (value: number) => void,
  ): Promise<{ status: 'ok' | 'aborted'; patch: PixelBlock | null }> {
    const radius =
      params.kind === 'gaussianBlur'
        ? clampGaussianRadius(params.radius)
        : clampSharpenRadius(params.radius);
    const readRect = filterReadRect(writeRect, this.layer, radius);
    if (!readRect) return { status: 'ok', patch: null };
    this.#abort?.abort();
    const ac = new AbortController();
    this.#abort = ac;
    const seq = ++this.#seq;
    const local = localRect(readRect, this.layer);
    const original = readPixels(this.#backup, local);
    try {
      const filtered =
        params.kind === 'gaussianBlur'
          ? await runGaussianBlur(original, radius, ac.signal, onProgress)
          : await runUnsharpMask(
              original,
              clampAmount(params.amount),
              radius,
              ac.signal,
              onProgress,
            );
      if (seq !== this.#seq || ac.signal.aborted) return { status: 'aborted', patch: null };
      const block: PixelBlock = {
        data: new Uint8ClampedArray(filtered),
        width: readRect.width,
        height: readRect.height,
      };
      return {
        status: 'ok',
        patch: mixFilterPatch(original, block, readRect, writeRect, this.doc.selection),
      };
    } catch (err) {
      if (isAbortError(err) || seq !== this.#seq) return { status: 'aborted', patch: null };
      throw err;
    }
  }
}
