import type { RGBA } from '../lib/color';
import type { Point, Rect } from '../lib/geometry';
import type { LayerId } from '../lib/id';
import type { PixelBlock } from '../document/surface';

/** 文档图层在指针操作期间的临时预览。 */
export type LivePaint =
  | {
      type: 'brush';
      layerId: LayerId;
      rect: Rect;
      coverageRect: Rect;
      /** 与 coverageRect 同尺寸，0..255 覆盖度；笔触内不叠加 */
      coverage: Uint8Array;
      color: RGBA;
      opacity: number;
    }
  | {
      type: 'movePixels';
      layerId: LayerId;
      rect: Rect;
      from: Rect;
      to: Rect;
      pixels: PixelBlock;
    }
  | {
      type: 'moveLayer';
      layerId: LayerId;
      rect: Rect;
      offset: Point;
    };
