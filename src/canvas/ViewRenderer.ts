import { isSoftwareCanvas, type Surface } from '../document/surface';
import type { Rect } from '../lib/geometry';
import type { Viewport } from './Viewport';

const PASTEBOARD = '#959595';
const CHECKER_A = '#ffffff';
const CHECKER_B = '#cdcdcd';
const CHECKER_CELL = 8;
const CANVAS_OUTLINE = 'rgba(0,0,0,0.35)';

let checkerPattern: CanvasPattern | null | undefined;

export type OverlayPainter = (ctx: CanvasRenderingContext2D, viewport: Viewport) => void;

/**
 * 把粘贴板、棋盘格与合成结果画到屏幕 canvas；overlay 画蚂蚁线与工具预览。
 */
export function renderView(opts: {
  screen: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  viewport: Viewport;
  composite: Surface;
  tiles?: { surface: Surface; rect: Rect }[];
  livePatch?: { surface: Surface; rect: Rect };
  paintOverlay?: OverlayPainter;
  overlayOnly?: boolean;
}): void {
  const { screen, overlay, viewport, composite } = opts;
  if (!opts.overlayOnly) {
    sizeToViewport(screen, viewport);
    const ctx = screen.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
    ctx.fillStyle = PASTEBOARD;
    ctx.fillRect(0, 0, viewport.cssWidth, viewport.cssHeight);

    const z = viewport.zoom;
    const { panX, panY, docWidth, docHeight } = viewport;
    ctx.save();
    ctx.translate(panX, panY);
    ctx.scale(z, z);
    ctx.beginPath();
    ctx.rect(0, 0, docWidth, docHeight);
    ctx.clip();
    fillChecker(ctx, docWidth, docHeight);
    ctx.imageSmoothingEnabled = z < 2;
    ctx.imageSmoothingQuality = z < 1 ? 'high' : 'low';
    drawComposite(ctx, composite, docWidth, docHeight);
    for (const { surface, rect } of opts.tiles ?? (opts.livePatch ? [opts.livePatch] : [])) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.width, rect.height);
      ctx.clip();
      fillChecker(ctx, docWidth, docHeight);
      drawCompositeAt(ctx, surface, rect.x, rect.y);
      ctx.restore();
    }
    ctx.restore();

    ctx.strokeStyle = CANVAS_OUTLINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(panX - 0.5, panY - 0.5, docWidth * z + 1, docHeight * z + 1);
  }

  sizeToViewport(overlay, viewport);
  const overlayCtx = overlay.getContext('2d');
  if (!overlayCtx) return;
  overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
  opts.paintOverlay?.(overlayCtx, viewport);
}

function sizeToViewport(canvas: HTMLCanvasElement, viewport: Viewport): void {
  const w = viewport.bitmapWidth;
  const h = viewport.bitmapHeight;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  canvas.style.width = `${viewport.cssWidth}px`;
  canvas.style.height = `${viewport.cssHeight}px`;
}

function fillChecker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  docW: number,
  docH: number,
): void {
  const pattern = getCheckerPattern(ctx);
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, docW, docH);
    return;
  }
  ctx.fillStyle = CHECKER_A;
  ctx.fillRect(0, 0, docW, docH);
}

function getCheckerPattern(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
): CanvasPattern | null {
  if (checkerPattern !== undefined) return checkerPattern;
  if (typeof document === 'undefined') {
    checkerPattern = null;
    return null;
  }
  const tile = document.createElement('canvas');
  tile.width = CHECKER_CELL * 2;
  tile.height = CHECKER_CELL * 2;
  const g = tile.getContext('2d');
  if (!g) {
    checkerPattern = null;
    return null;
  }
  g.fillStyle = CHECKER_A;
  g.fillRect(0, 0, tile.width, tile.height);
  g.fillStyle = CHECKER_B;
  g.fillRect(0, 0, CHECKER_CELL, CHECKER_CELL);
  g.fillRect(CHECKER_CELL, CHECKER_CELL, CHECKER_CELL, CHECKER_CELL);
  checkerPattern = ctx.createPattern(tile, 'repeat');
  return checkerPattern;
}

function drawComposite(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  composite: Surface,
  docW: number,
  docH: number,
): void {
  drawCompositeAt(ctx, composite, 0, 0, docW, docH);
}

function drawCompositeAt(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  composite: Surface,
  x: number,
  y: number,
  width = composite.width,
  height = composite.height,
): void {
  if (isSoftwareCanvas(composite)) {
    if (!('putImageData' in ctx)) return;
    const img = {
      data: composite.data,
      width: composite.width,
      height: composite.height,
    } as ImageData;
    try {
      ctx.putImageData(img, Math.round(x), Math.round(y));
    } catch {
      // jsdom 等环境可能无法把软件表面画到屏幕 canvas。
    }
    return;
  }
  ctx.drawImage(composite as CanvasImageSource, x, y, width, height);
}
