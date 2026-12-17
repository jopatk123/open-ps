import { defaultBrush } from '../../tools/brush/options';
/**
 * 全局工具与拾色器颜色（与文档无关）。文档数据在 workspace store。
 */
import { defineStore } from 'pinia';
import { S } from '../strings';
import type { ToolId } from '../toolDefs';
import {
  defaultTextToolOptions,
  type ToolOptionsSnapshot,
  type TextToolOptions,
} from '../../tools/Tool';

export type SelectionMode = 'new' | 'add' | 'subtract' | 'intersect';
export type TextAlign = 'left' | 'center' | 'right';

export interface ToolOptions {
  move: { autoSelect: boolean; snap: boolean };
  marquee: ToolOptionsSnapshot['marquee'];
  pen: ToolOptionsSnapshot['pen'];
  lasso: ToolOptionsSnapshot['lasso'];
  magicWand: ToolOptionsSnapshot['magicWand'];
  brush: ToolOptionsSnapshot['brush'];
  eyedropper: { sampleSize: 'point' | 'average3'; sample: 'all' | 'current' };
  clone: { size: number; hardness: number; opacity: number; aligned: boolean };
  fill: ToolOptionsSnapshot['fill'];
  text: TextToolOptions;
}

export const PALETTE_SIZE = 15;
export const DEFAULT_FOREGROUND = '#ffffff';

function defaultToolOptions(): ToolOptions {
  return {
    move: { autoSelect: true, snap: true },
    marquee: {
      mode: 'new',
      shape: 'rect',
      feather: 0,
      style: 'normal',
      ratio: { x: 1, y: 1 },
      size: { x: 100, y: 100 },
    },
    pen: { mode: 'new', feather: 0, antiAlias: true, preview: true },
    lasso: { mode: 'new', polygon: false, feather: 0 },
    magicWand: {
      mode: 'new',
      tolerance: 32,
      contiguous: true,
      antiAlias: true,
      expand: 0,
      allLayers: false,
    },
    brush: defaultBrush(),
    eyedropper: { sampleSize: 'point', sample: 'all' },
    clone: { size: 20, hardness: 100, opacity: 100, aligned: true },
    fill: {
      tolerance: 32,
      contiguous: true,
      antiAlias: true,
      expand: 0,
      allLayers: false,
      opacity: 100,
    },
    text: defaultTextToolOptions(S.fonts[0]!.value),
  };
}

export const useShellStore = defineStore('shell', {
  state: () => ({
    transformLinked: true,
    transformSnap: true,
    cropRatio: 0,
    savedTextStyle: null as { color: string; options: TextToolOptions } | null,
    activeToolId: 'move' as ToolId,
    toolOptions: defaultToolOptions(),
    foregroundColor: DEFAULT_FOREGROUND,
    recentColors: [] as string[],
    favoriteColors: [] as string[],
    spaceDown: false,
    altDown: false,
    shiftDown: false,
    primaryDown: false,
    precise: false,
    adjustingBrush: false,
    separateEraser: false,
    eraserBrush: defaultBrush(),
  }),

  getters: {
    activeBrush: (state) =>
      state.activeToolId === 'eraser' && state.separateEraser
        ? state.eraserBrush
        : state.toolOptions.brush,
  },
  actions: {
    setTool(id: ToolId) {
      this.activeToolId = id;
    },
    setForeground(hex: string) {
      this.foregroundColor = hex;
    },
    rememberColor(hex: string) {
      this.recentColors = [hex, ...this.recentColors.filter((c) => c !== hex)].slice(
        0,
        PALETTE_SIZE,
      );
    },
    toggleFavorite(hex: string) {
      if (this.favoriteColors.includes(hex))
        this.favoriteColors = this.favoriteColors.filter((c) => c !== hex);
      else if (this.favoriteColors.length < PALETTE_SIZE)
        this.favoriteColors = [...this.favoriteColors, hex];
    },
    resetForeground() {
      this.foregroundColor = DEFAULT_FOREGROUND;
    },
    setSpaceDown(down: boolean) {
      this.spaceDown = down;
    },
    setAltDown(down: boolean) {
      this.altDown = down;
    },
    adjustBrush(sizeDelta: number, hardnessDelta: number) {
      const b = this.activeToolId === 'clone' ? this.toolOptions.clone : this.activeBrush;
      b.size = Math.max(1, Math.min(1000, b.size + sizeDelta));
      b.hardness = Math.max(0, Math.min(100, b.hardness + hardnessDelta));
    },
  },
});
