import type { AdjustmentPreview } from '../canvas/AdjustmentPreview';
import { drawSelectionMask } from '../canvas/overlays/selectionMask';
import type { SelectionPreview } from '../tools/Tool';
import { Compositor } from '../canvas/Compositor';
import type { LivePaint } from '../document/ops/compositeLayers';
import { drawMarchingAnts } from '../canvas/overlays/marchingAnts';
import { renderView, type OverlayPainter } from '../canvas/ViewRenderer';
import { Viewport } from '../canvas/Viewport';
import type { Document } from '../document/Document';
import { previewLayerDrop, type LayerDropPreview } from './crossDocumentDrag';

const WHEEL_NOTCH_MIN_PX = 40;
const WHEEL_PIXELS_PER_DOUBLING = 240;
const WHEEL_LINE_PX = 16;

/**
 * 每个文档一份视口 + 合成器。UI 经 workspace 调用，不直接碰 canvas/。
 */
export class DocumentView {
  readonly doc: Document;
  readonly viewport: Viewport;
  readonly compositor: Compositor;
  adjustmentPreview: AdjustmentPreview | null = null;
  livePaint: LivePaint | null = null;
  antsOffset = 0;
  showSelectionMask = false;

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
      const { deltaY, deltaMode } = e;
      if (!Number.isFinite(deltaY) || deltaY === 0) return;
      if (deltaMode !== 0 || Math.abs(deltaY) >= WHEEL_NOTCH_MIN_PX) {
        this.viewport.zoomByStop(deltaY > 0 ? -1 : 1, around);
      } else {
        const factor = 2 ** (-deltaY / WHEEL_PIXELS_PER_DOUBLING);
        this.viewport.zoomAround(around, this.viewport.zoom * factor);
      }
      return;
    }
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
    dropPreview?: LayerDropPreview,
    preview?: SelectionPreview,
  ): void {
    const previewFrame = this.adjustmentPreview;
    if (
      previewFrame &&
      (previewFrame.revision !== this.doc.history.revision ||
        previewFrame.target.id !== this.doc.activeLayerId)
    )
      this.adjustmentPreview = null;
    const composite =
      this.adjustmentPreview?.surface ??
      (overlayOnly ? this.compositor.cache : this.compositor.composite());
    let livePatch;
    let tiles;
    if (!overlayOnly) {
      if (dropPreview) livePatch = previewLayerDrop(dropPreview.drag, this, dropPreview.drop);
      else if (this.livePaint?.tiles)
        tiles = this.compositor.previewTiles(this.livePaint.tiles, this.viewport.visibleDocRect());
      else if (this.livePaint) livePatch = this.compositor.compositeLive(this.livePaint);
    }
    renderView({
      screen,
      overlay,
      viewport: this.viewport,
      composite,
      tiles,
      livePatch: livePatch ?? undefined,
      overlayOnly,
      paintOverlay: (g, viewport) => {
        const live = this.livePaint;
        const offset =
          live?.type === 'movePixels'
            ? { x: live.to.x - live.from.x, y: live.to.y - live.from.y }
            : preview?.offset;
        const selection = preview ? preview.selection : this.doc.selection;
        if (selection && live?.type !== 'transform') {
          if (this.showSelectionMask) drawSelectionMask(g, selection, viewport, offset);
          else drawMarchingAnts(g, selection, viewport, this.antsOffset, offset);
        }
        extra?.(g, viewport);
      },
    });
  }

  tickAnts(): void {
    this.antsOffset = (this.antsOffset + 1) % 8;
  }
}
