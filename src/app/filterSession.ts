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
import type { ColorAdjustOp } from '../filters/colorAdjust';
import { runColorAdjust, runGaussianBlur, runUnsharpMask } from '../filters/client';
import { clampAmount, clampGaussianRadius, clampSharpenRadius } from '../filters/params';
import { S } from './strings';

export {
  clampAmount,
  clampBrightness,
  clampContrast,
  clampGaussianRadius,
  clampHue,
  clampLightness,
  clampSaturation,
  clampSharpenRadius,
  BRIGHTNESS,
  CONTRAST,
  GAUSSIAN_RADIUS,
  HUE,
  LIGHTNESS,
  SATURATION,
  SHARPEN_AMOUNT,
  SHARPEN_RADIUS,
} from '../filters/params';

export type FilterDialogKind = 'gaussianBlur' | 'sharpen' | 'brightnessContrast' | 'hueSaturation';

export type FilterParams =
  | { kind: 'gaussianBlur'; radius: number }
  | { kind: 'sharpen'; amount: number; radius: number }
  | ColorAdjustOp;

export function filterHistoryLabel(params: FilterParams): string {
  switch (params.kind) {
    case 'gaussianBlur':
      return S.history.gaussianBlur;
    case 'sharpen':
      return S.history.sharpen;
    case 'brightnessContrast':
      return S.history.brightnessContrast;
    case 'hueSaturation':
      return S.history.hueSaturation;
    case 'desaturate':
      return S.history.desaturate;
    case 'invert':
      return S.history.invertColors;
  }
}

function filterRadius(params: FilterParams): number {
  if (params.kind === 'gaussianBlur') return clampGaussianRadius(params.radius);
  if (params.kind === 'sharpen') return clampSharpenRadius(params.radius);
  return 0;
}

function runFilter(
  original: PixelBlock,
  params: FilterParams,
  radius: number,
  signal: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<Uint8ClampedArray> {
  if (params.kind === 'gaussianBlur') {
    return runGaussianBlur(original, radius, signal, onProgress);
  }
  if (params.kind === 'sharpen') {
    return runUnsharpMask(original, clampAmount(params.amount), radius, signal, onProgress);
  }
  return runColorAdjust(original, params, signal, onProgress);
}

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
    const writeRect = this.layer.locked ? null : this.#writeRect(viewport);
    if (!writeRect) {
      this.#restore();
      return;
    }
    const { signal } = this.#startJob();
    const patch = await this.#compute(params, writeRect, signal, onProgress);
    if (signal.aborted) return;
    this.#restore();
    if (!patch || this.layer.locked) return;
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
    if (this.layer.locked) {
      this.dispose();
      return false;
    }
    const writeRect = this.#writeRect();
    if (!writeRect) {
      this.dispose();
      return true;
    }
    this.cancelPending();
    const controller = this.#startJob();
    const { signal } = controller;
    const selection = this.doc.selection;
    const abort = () => controller.abort();
    const stopListening = [
      this.doc.events.on('selection', abort),
      this.doc.events.on('structure', abort),
      this.doc.events.on('pixels', ({ layerId }) => {
        if (layerId === this.layer.id) abort();
      }),
    ];
    let patch: PixelBlock | null;
    try {
      patch = await this.#compute(params, writeRect, signal, onProgress);
    } finally {
      for (const stop of stopListening) stop();
    }
    if (this.layer.locked) {
      this.dispose();
      return false;
    }
    if (signal.aborted || this.doc.selection !== selection || this.doc.activeLayer !== this.layer) {
      return false;
    }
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

  #startJob(): AbortController {
    const controller = new AbortController();
    this.#abort = controller;
    return controller;
  }

  async #compute(
    params: FilterParams,
    writeRect: Rect,
    signal: AbortSignal,
    onProgress?: (value: number) => void,
  ): Promise<PixelBlock | null> {
    const radius = filterRadius(params);
    const readRect = filterReadRect(writeRect, this.layer, radius);
    if (!readRect) return null;
    const local = localRect(readRect, this.layer);
    const original = readPixels(this.#backup, local);
    try {
      const filtered = await runFilter(original, params, radius, signal, onProgress);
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
