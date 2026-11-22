import { Compositor } from '../canvas/Compositor';
import type { LivePaint } from '../document/ops/compositeLayers';
import { drawMarchingAnts } from '../canvas/overlays/marchingAnts';
import { renderView, type OverlayPainter } from '../canvas/ViewRenderer';
import { Viewport } from '../canvas/Viewport';
import type { Document } from '../document/Document';

const WHEEL_STOP_PX = 80;
const WHEEL_LINE_PX = 16;

/**
 * 每个文档一份视口 + 合成器。UI 经 workspace 调用，不直接碰 canvas/。
 */
export class DocumentView {
  readonly doc: Document;
  readonly viewport: Viewport;
  readonly compositor: Compositor;
  livePaint: LivePaint | null = null;
  #wheelAcc = 0;
  antsOffset = 0;

  constructor(doc: Document) {
    this.doc = doc;
    this.viewport = new Viewport(doc.view, doc.width, doc.height);
    this.compositor = new Compositor(doc);
  }

  dispose(): void {
    this.compositor.dispose();
  }

  syncDocumentSize(width: number, height: number): void {
    this.viewport.setDocumentSize(width, height);
  }

  setHostSize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.viewport.setHostSize(cssWidth, cssHeight, dpr);
  }

  handleWheel(
    e: Pick<
      WheelEvent,
      | 'deltaX'
      | 'deltaY'
      | 'deltaMode'
      | 'ctrlKey'
      | 'metaKey'
      | 'altKey'
      | 'shiftKey'
      | 'offsetX'
      | 'offsetY'
    >,
  ): void {
    const around = { x: e.offsetX, y: e.offsetY };
    const zoomMod = e.ctrlKey || e.metaKey || e.altKey;
    if (zoomMod) {
      if (e.deltaY !== 0) this.#zoomByWheel(e.deltaY, e.deltaMode, around);
      return;
    }
    this.#wheelAcc = 0;
    const page = e.deltaMode === 2;
    const line = e.deltaMode === 1 ? WHEEL_LINE_PX : 1;
    if (e.shiftKey) {
      this.viewport.panBy(-(e.deltaX + e.deltaY) * (page ? this.viewport.cssWidth : line), 0);
      return;
    }
    this.viewport.panBy(
      -e.deltaX * (page ? this.viewport.cssWidth : line),
      -e.deltaY * (page ? this.viewport.cssHeight : line),
    );
  }

  paint(
    screen: HTMLCanvasElement,
    overlay: HTMLCanvasElement,
    extra?: OverlayPainter,
    overlayOnly = false,
  ): void {
    const composite = overlayOnly ? this.compositor.cache : this.compositor.composite();
    const livePatch =
      !overlayOnly && this.livePaint ? this.compositor.compositeLive(this.livePaint) : null;
    renderView({
      screen,
      overlay,
      viewport: this.viewport,
      composite,
      livePatch: livePatch ?? undefined,
      overlayOnly,
      paintOverlay: (g, viewport) => {
        const live = this.livePaint;
        const offset =
          live?.type === 'movePixels'
            ? { x: live.to.x - live.from.x, y: live.to.y - live.from.y }
            : undefined;
        if (this.doc.selection && live?.type !== 'transform') {
          drawMarchingAnts(g, this.doc.selection, viewport, this.antsOffset, offset);
        }
        extra?.(g, viewport);
      },
    });
  }

  tickAnts(): void {
    this.antsOffset = (this.antsOffset + 1) % 8;
  }

  #zoomByWheel(deltaY: number, deltaMode: number, around: { x: number; y: number }): void {
    const discrete = deltaMode !== 0 || Math.abs(deltaY) >= WHEEL_STOP_PX / 2;
    if (discrete) {
      this.#wheelAcc = 0;
      this.viewport.zoomByStop(deltaY > 0 ? -1 : 1, around);
      return;
    }
    this.#wheelAcc += deltaY;
    while (this.#wheelAcc >= WHEEL_STOP_PX) {
      this.viewport.zoomByStop(-1, around);
      this.#wheelAcc -= WHEEL_STOP_PX;
    }
    while (this.#wheelAcc <= -WHEEL_STOP_PX) {
      this.viewport.zoomByStop(1, around);
      this.#wheelAcc += WHEEL_STOP_PX;
    }
  }
}
