import type { CommandId, MenuId } from '../strings';

export type { CommandId, MenuId };

export interface Shortcut {
  /** `KeyboardEvent.code`，如 `KeyN`、`F5`、`Backspace` */
  code: string;
  /** Windows 为 Ctrl，macOS 自动匹配 ⌘ */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export type DialogId =
  | 'shortcuts'
  | 'new'
  | 'clipboard'
  | 'open'
  | 'export'
  | 'colorPicker'
  | 'textColorPicker'
  | 'featherSelection'
  | 'modifySelection'
  | 'canvasSize'
  | 'imageSize'
  | 'duplicateTo'
  | 'gaussianBlur'
  | 'sharpen'
  | 'brightnessContrast'
  | 'hueSaturation';

/** 命令执行与可用性判断所需的上下文。 */
export interface AppContext {
  hasDocument: boolean;
  hasSelection: boolean;
  contentAwareFillBusy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
  layerCount: number;
  hasVisibleLayer: boolean;
  /** 当前图层下标，0 = 最底层；无文档时为 -1 */
  activeLayerIndex: number;
  activeLayerIsText: boolean;
  activeLayerVisible: boolean;
  activeAdjustment?: boolean;
  activeLayerLocked: boolean;
  layerBelowVisible: boolean;
  layerBelowLocked: boolean;
  hasLockedLayer: boolean;
  groupFocused: boolean;
  canGroupLayers: boolean;
  canUngroupLayers: boolean;
  canMergeDown: boolean;
  openDialog(id: DialogId): void;
  openExport(format?: 'png' | 'jpeg' | 'webp' | 'pdf' | 'ops'): void;
  startContentAwareFill(): void;
  undo(): void;
  redo(): void;
  newLayer(): void;
  newAdjustment(): void;
  duplicateLayer(): void;
  copy(): void;
  copyMerged(): void;
  cut(): void;
  paste(): void;
  newFromClipboard(): void;
  selectAll(): void;
  togglePanels(): void;
  zoomIn(): void;
  zoomOut(): void;
  fitToWindow(): void;
  actualPixels(): void;
  deselect(): void;
  invertSelection(): void;
  clearSelectedPixels(): void;
  fillForeground(): void;
  mergeDown(): void;
  mergeVisible(): void;
  stampVisible(): void;
  rasterizeLayer(): void;
  groupLayers(): void;
  ungroupLayers(): void;
  canRepeat: boolean;
  repeatEffect(): void;
  openFilter(
    id: Extract<DialogId, 'gaussianBlur' | 'sharpen' | 'brightnessContrast' | 'hueSaturation'>,
  ): void;
  applyColorAdjust(kind: 'desaturate' | 'invert'): void;
  startFreeTransform(): void;
}

export interface MenuPlacement {
  menu: MenuId;
  order: number;
  separatorBefore?: boolean;
}

export interface AppCommand {
  id: CommandId;
  label: string;
  menu?: MenuPlacement;
  /** 第一个用于菜单显示 */
  shortcuts?: readonly Shortcut[];
  enabled?(ctx: AppContext): boolean;
  run(ctx: AppContext): void | Promise<void>;
  /**
   * 匹配快捷键时不 preventDefault、不执行，把事件留给浏览器原生处理
   *（如 Ctrl+V 的 paste 事件）。菜单点击仍走 run。
   */
  deferToNative?: boolean;
}
