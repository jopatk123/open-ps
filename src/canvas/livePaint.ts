import type { RGBA } from '../lib/color';
import type { Rect } from '../lib/geometry';
import type { LayerId } from '../lib/id';
import type { PixelBlock } from '../document/surface';

/** 合成时插在指定图层之上的临时像素（画笔缓冲、浮动选区）。 */
export type LivePaint =
  | {
      type: 'brush';
      layerId: LayerId;
      rect: Rect;
      /** 与 rect 同尺寸，0..255 覆盖度；笔触内不叠加 */
      coverage: Uint8Array;
      color: RGBA;
      opacity: number;
    }
  | {
      type: 'pixels';
      layerId: LayerId;
      rect: Rect;
      pixels: PixelBlock;
    };
