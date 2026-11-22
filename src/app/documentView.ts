import { Compositor } from '../canvas/Compositor';
import { renderView } from '../canvas/ViewRenderer';
import { Viewport } from '../canvas/Viewport';
import type { Document } from '../document/Document';

const WHEEL_STOP_PX = 80;

/**
 * 每个文档一份视口 + 合成器。UI 经 workspace 调用，不直接碰 canvas/。
 */
export class DocumentView {
  readonly viewport: Viewport;
  readonly compositor: Compositor;
  #wheelAcc = 0;

  constructor(doc: Document) {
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

  handleWheel(e: {
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    offsetX: number;
    offsetY: number;
  }): void {
    const around = { x: e.offsetX, y: e.offsetY };
    const zoomMod = e.ctrlKey || e.metaKey || e.altKey;
    if (zoomMod) {
      this.#zoomByWheel(e.deltaY, e.deltaMode, around);
      return;
    }
    if (e.shiftKey) {
      this.viewport.panBy(-(e.deltaX + e.deltaY), 0);
      return;
    }
    this.viewport.panBy(-e.deltaX, -e.deltaY);
  }

  paint(screen: HTMLCanvasElement, overlay: HTMLCanvasElement): void {
    const composite = this.compositor.composite();
    renderView({ screen, overlay, viewport: this.viewport, composite });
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
