import type { BlendMode } from '../../document/ops/blendModes';

export interface BrushOptions {
  size: number;
  hardness: number;
  opacity: number;
  maskMode: 'hide' | 'reveal';
  flow: number;
  spacing: number;
  smoothing: number;
  pencil: boolean;
  pressureSize: boolean;
  pressureFlow: boolean;
  minSize: number;
  mode: BlendMode;
  airbrush: boolean;
  roundness: number;
  angle: number;
  texture: number;
  scatter: number;
  tip?: Uint8Array;
}

export function defaultBrush(): BrushOptions {
  return {
    size: 20,
    hardness: 100,
    opacity: 100,
    maskMode: 'hide',
    flow: 100,
    spacing: 12,
    smoothing: 10,
    pencil: false,
    pressureSize: false,
    pressureFlow: false,
    minSize: 10,
    mode: 'normal',
    airbrush: false,
    roundness: 100,
    angle: 0,
    texture: 0,
    scatter: 0,
  };
}

export function pressureOptions(options: BrushOptions, pressure: number) {
  const ratio = options.minSize / 100;
  return {
    ...options,
    size: options.pressureSize
      ? Math.max(1, options.size * (ratio + (1 - ratio) * pressure))
      : options.size,
    flow: options.pressureFlow ? options.flow * pressure : options.flow,
  };
}
