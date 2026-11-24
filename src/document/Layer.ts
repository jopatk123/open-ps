import type { RGBA } from '../lib/color';
import { createId, type LayerId } from '../lib/id';
import type { BlendMode } from './ops/blendModes';
import { cloneSurface, createSurface, fillSurface, get2d, type Surface } from './surface';

export interface TextSource {
  content: string;
  fontFamily: string;
  fontSizePx: number;
  color: RGBA;
  align: 'left' | 'center' | 'right';
  /** null / 缺省 = 自动行距 */
  leadingPx?: number | null;
  /** 千分之 em，默认 0 */
  tracking?: number;
  /** 水平缩放百分比，默认 100 */
  scaleX?: number;
  /** 垂直缩放百分比，默认 100 */
  scaleY?: number;
  fauxBold?: boolean;
  fauxItalic?: boolean;
  allCaps?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
}

export function cloneTextSource(source: TextSource): TextSource {
  return { ...source, color: { ...source.color } };
}

export class Layer {
  readonly id: LayerId;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  blendMode: BlendMode;
  x: number;
  y: number;
  surface: Surface;
  text?: TextSource;

  constructor(init: {
    id?: LayerId;
    name: string;
    width: number;
    height: number;
    visible?: boolean;
    opacity?: number;
    blendMode?: BlendMode;
    x?: number;
    y?: number;
    surface?: Surface;
    text?: TextSource;
    fill?: RGBA;
  }) {
    this.id = init.id ?? createId('layer');
    this.name = init.name;
    this.visible = init.visible ?? true;
    this.opacity = init.opacity ?? 1;
    this.blendMode = init.blendMode ?? 'normal';
    this.x = init.x ?? 0;
    this.y = init.y ?? 0;
    this.surface = init.surface ?? createSurface(init.width, init.height);
    if (init.fill) fillSurface(this.surface, init.fill);
    if (init.text) this.text = cloneTextSource(init.text);
  }

  get isText(): boolean {
    return this.text !== undefined;
  }

  /** 占位缩略图：完全不透明填充显示为白块，否则棋盘格。 */
  get filled(): boolean {
    return !this.isText && isOpaqueFill(this.surface);
  }

  clone(name: string): Layer {
    return new Layer({
      name,
      width: this.surface.width,
      height: this.surface.height,
      visible: this.visible,
      opacity: this.opacity,
      blendMode: this.blendMode,
      x: this.x,
      y: this.y,
      surface: cloneSurface(this.surface),
      text: this.text ? cloneTextSource(this.text) : undefined,
    });
  }
}

function isOpaqueFill(s: Surface): boolean {
  // 只看四角，足够区分新建白底/前景色与透明图层。
  const corners = [
    [0, 0],
    [s.width - 1, 0],
    [0, s.height - 1],
    [s.width - 1, s.height - 1],
  ] as const;
  try {
    const ctx = get2d(s);
    for (const [x, y] of corners) {
      const px = ctx.getImageData(x, y, 1, 1).data;
      if ((px[3] ?? 0) < 255) return false;
    }
    return true;
  } catch {
    return false;
  }
}
