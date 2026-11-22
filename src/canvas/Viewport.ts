import { clamp, intersectRect, type Point, type Rect } from '../lib/geometry';
import type { ViewState } from '../document/Document';

/** PRODUCT §5.2 缩放档位。 */
export const ZOOM_STOPS: readonly number[] = [
  1 / 16,
  1 / 12,
  1 / 8,
  1 / 6,
  1 / 4,
  1 / 3,
  1 / 2,
  2 / 3,
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  8,
  12,
  16,
  32,
];

export const MIN_ZOOM = ZOOM_STOPS[0]!;
export const MAX_ZOOM = ZOOM_STOPS[ZOOM_STOPS.length - 1]!;
export const FIT_PADDING = 40;
/** 平移时画布至少留在视口内的 CSS 像素。 */
const MIN_VISIBLE_PX = 64;

const STOP_EPS = 1e-6;

export function createViewState(zoom = 1): ViewState {
  return { zoom, panX: 0, panY: 0, fitted: false };
}

/** 用于标签标题与状态栏：100、66.67、8.33、47.6 */
export function formatZoomPercent(zoom: number): string {
  const pct = zoom * 100;
  const rounded = Math.round(pct * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) return String(Math.round(rounded));
  const two = rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return two;
}

export function parseZoomPercent(text: string): number | null {
  const match = /^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)\s*%?$/.exec(text.trim());
  if (!match?.[1]) return null;
  const n = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function clampZoom(zoom: number): number {
  return clamp(zoom, MIN_ZOOM, MAX_ZOOM);
}

export function nearestZoomStop(zoom: number): number {
  let best = ZOOM_STOPS[0]!;
  let bestDist = Math.abs(zoom - best);
  for (const stop of ZOOM_STOPS) {
    const d = Math.abs(zoom - stop);
    if (d < bestDist) {
      best = stop;
      bestDist = d;
    }
  }
  return best;
}

export function nextZoomStop(zoom: number, direction: 1 | -1): number {
  if (direction > 0) {
    const found = ZOOM_STOPS.find((s) => s > zoom + STOP_EPS);
    return found ?? MAX_ZOOM;
  }
  for (let i = ZOOM_STOPS.length - 1; i >= 0; i--) {
    const s = ZOOM_STOPS[i]!;
    if (s < zoom - STOP_EPS) return s;
  }
  return MIN_ZOOM;
}

export class Viewport {
  cssWidth = 0;
  cssHeight = 0;
  dpr = 1;
  docWidth: number;
  docHeight: number;
  readonly state: ViewState;

  constructor(state: ViewState, docWidth: number, docHeight: number) {
    this.state = state;
    this.docWidth = docWidth;
    this.docHeight = docHeight;
  }

  get zoom(): number {
    return this.state.zoom;
  }

  get panX(): number {
    return this.state.panX;
  }

  get panY(): number {
    return this.state.panY;
  }

  get bitmapWidth(): number {
    return Math.max(1, Math.round(this.cssWidth * this.dpr));
  }

  get bitmapHeight(): number {
    return Math.max(1, Math.round(this.cssHeight * this.dpr));
  }

  setDocumentSize(width: number, height: number): void {
    this.docWidth = width;
    this.docHeight = height;
    this.clampPan();
  }

  setHostSize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.cssWidth = Math.max(0, cssWidth);
    this.cssHeight = Math.max(0, cssHeight);
    this.dpr = dpr > 0 ? dpr : 1;
    if (this.cssWidth > 0 && this.cssHeight > 0 && !this.state.fitted) {
      this.fitToWindow({ maxZoom: 1 });
      return;
    }
    this.clampPan();
  }

  toDoc(p: Point): Point {
    const z = this.state.zoom;
    return { x: (p.x - this.state.panX) / z, y: (p.y - this.state.panY) / z };
  }

  toScreen(p: Point): Point {
    const z = this.state.zoom;
    return { x: p.x * z + this.state.panX, y: p.y * z + this.state.panY };
  }

  zoomAround(screen: Point, newZoom: number): void {
    const z = clampZoom(newZoom);
    const old = this.state.zoom;
    if (z === old) return;
    if (old <= 0) {
      this.state.zoom = z;
      this.clampPan();
      return;
    }
    this.state.panX = screen.x - ((screen.x - this.state.panX) * z) / old;
    this.state.panY = screen.y - ((screen.y - this.state.panY) * z) / old;
    this.state.zoom = z;
    this.clampPan();
  }

  zoomByStop(direction: 1 | -1, around?: Point): void {
    this.zoomAround(around ?? this.center(), nextZoomStop(this.state.zoom, direction));
  }

  setZoomPercent(percent: number, around?: Point): void {
    this.zoomAround(around ?? this.center(), percent / 100);
  }

  fitToWindow(opts: { maxZoom?: number } = {}): void {
    if (this.cssWidth <= 0 || this.cssHeight <= 0 || this.docWidth <= 0 || this.docHeight <= 0) {
      return;
    }
    const availW = Math.max(1, this.cssWidth - FIT_PADDING * 2);
    const availH = Math.max(1, this.cssHeight - FIT_PADDING * 2);
    let z = Math.min(availW / this.docWidth, availH / this.docHeight);
    if (opts.maxZoom !== undefined) z = Math.min(z, opts.maxZoom);
    this.state.zoom = clampZoom(z);
    this.centerDocument();
    this.state.fitted = true;
  }

  actualPixels(around?: Point): void {
    this.zoomAround(around ?? this.center(), 1);
  }

  panBy(dx: number, dy: number): void {
    this.state.panX += dx;
    this.state.panY += dy;
    this.clampPan();
  }

  /** 当前视口覆盖的文档矩形，与画布求交；尚未布局时返回整幅文档。 */
  visibleDocRect(): Rect | null {
    if (this.cssWidth <= 0 || this.cssHeight <= 0 || this.state.zoom <= 0) {
      return { x: 0, y: 0, width: this.docWidth, height: this.docHeight };
    }
    const tl = this.toDoc({ x: 0, y: 0 });
    const br = this.toDoc({ x: this.cssWidth, y: this.cssHeight });
    return intersectRect(
      {
        x: tl.x,
        y: tl.y,
        width: br.x - tl.x,
        height: br.y - tl.y,
      },
      { x: 0, y: 0, width: this.docWidth, height: this.docHeight },
    );
  }

  center(): Point {
    return { x: this.cssWidth / 2, y: this.cssHeight / 2 };
  }

  centerDocument(): void {
    const z = this.state.zoom;
    this.state.panX = (this.cssWidth - this.docWidth * z) / 2;
    this.state.panY = (this.cssHeight - this.docHeight * z) / 2;
    this.clampPan();
  }

  clampPan(): void {
    if (this.cssWidth <= 0 || this.cssHeight <= 0) return;
    const w = this.docWidth * this.state.zoom;
    const h = this.docHeight * this.state.zoom;
    const minX = Math.min(MIN_VISIBLE_PX, w, this.cssWidth);
    const minY = Math.min(MIN_VISIBLE_PX, h, this.cssHeight);
    this.state.panX = clamp(this.state.panX, minX - w, this.cssWidth - minX);
    this.state.panY = clamp(this.state.panY, minY - h, this.cssHeight - minY);
  }
}
