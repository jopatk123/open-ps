import type { Adjustment } from '../lib/adjustments/model';
import type { TextEffects } from './textEffects';
import type { RGBA } from '../lib/color';
import type { Rect } from '../lib/geometry';
import { createId, type LayerId } from '../lib/id';
import type { BlendMode } from './ops/blendModes';
import {
  AdjustmentSurface,
  cloneSurface,
  createSurface,
  fillSurface,
  type Surface,
} from './surface';

export interface TextSource {
  effects?: TextEffects;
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
  return {
    ...source,
    color: { ...source.color },
    ...(source.effects ? { effects: { ...source.effects } } : {}),
  };
}

export function layerRect(layer: Pick<Layer, 'x' | 'y' | 'surface'>): Rect {
  return { x: layer.x, y: layer.y, width: layer.surface.width, height: layer.surface.height };
}

export class Layer {
  readonly id: LayerId;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  blendMode: BlendMode;
  locked: boolean;
  x: number;
  y: number;
  surface: Surface;
  /** 与表面同尺寸的灰度蒙版；缺省表示无蒙版。 */
  mask?: Uint8Array;
  adjustment?: Adjustment;
  text?: TextSource;

  constructor(init: {
    id?: LayerId;
    name: string;
    width: number;
    height: number;
    visible?: boolean;
    opacity?: number;
    blendMode?: BlendMode;
    locked?: boolean;
    x?: number;
    y?: number;
    surface?: Surface;
    mask?: Uint8Array;
    adjustment?: Adjustment;
    text?: TextSource;
    fill?: RGBA;
  }) {
    this.id = init.id ?? createId('layer');
    this.name = init.name;
    this.visible = init.visible ?? true;
    this.opacity = init.opacity ?? 1;
    this.blendMode = init.blendMode ?? 'normal';
    this.locked = init.locked === true;
    this.x = init.x ?? 0;
    this.y = init.y ?? 0;
    this.adjustment = init.adjustment ? structuredClone(init.adjustment) : undefined;
    this.surface = this.adjustment
      ? new AdjustmentSurface(init.width, init.height)
      : (init.surface ?? createSurface(init.width, init.height));
    if (init.fill) fillSurface(this.surface, init.fill);
    if (init.mask && init.mask.length === this.surface.width * this.surface.height) {
      this.mask = new Uint8Array(init.mask);
    }
    if (init.text) this.text = cloneTextSource(init.text);
  }

  get isText(): boolean {
    return this.text !== undefined;
  }

  clone(name: string): Layer {
    return new Layer({
      name,
      width: this.surface.width,
      height: this.surface.height,
      visible: this.visible,
      opacity: this.opacity,
      blendMode: this.blendMode,
      locked: this.locked,
      x: this.x,
      y: this.y,
      surface: cloneSurface(this.surface),
      adjustment: this.adjustment,
      mask: this.mask,
      text: this.text ? cloneTextSource(this.text) : undefined,
    });
  }
}
