import { LayerSurfaceSizeError } from '../document/ops/canvasGeometry';
import {
  measureTextLayout,
  paintText,
  textCaretAt,
  textSurfaceOrigin,
} from '../document/ops/renderText';

import type { TextSource } from '../document/Layer';
import type { Point } from '../lib/geometry';

export function textPreview(source: TextSource) {
  try {
    const layout = measureTextLayout(source);
    return {
      innerWidth: layout.width - layout.padX * 2,
      origin: textSurfaceOrigin({ x: 0, y: 0 }, layout, source.align),
      caret: (point: Point) => textCaretAt(source, layout, point),
      paint(canvas: HTMLCanvasElement) {
        canvas.width = layout.width;
        canvas.height = layout.height;
        paintText(canvas, source, layout);
      },
    };
  } catch (error) {
    if (error instanceof LayerSurfaceSizeError) return null;
    throw error;
  }
}
