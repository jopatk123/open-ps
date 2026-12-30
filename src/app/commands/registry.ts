import { S, type CommandId } from '../strings';
import type { AppCommand, AppContext, MenuPlacement, Shortcut } from './types';

const hasDoc = (ctx: AppContext) => ctx.hasDocument;
const hasSelection = (ctx: AppContext) => ctx.hasDocument && ctx.hasSelection;
const canEditActive = (ctx: AppContext) =>
  ctx.hasDocument &&
  ctx.activeLayerIndex >= 0 &&
  !ctx.activeAdjustment &&
  !ctx.activeLayerLocked &&
  !ctx.groupFocused;

function cmd(
  id: CommandId,
  menu: MenuPlacement,
  shortcuts: readonly Shortcut[],
  run: AppCommand['run'],
  enabled?: AppCommand['enabled'],
): AppCommand {
  return { id, label: S.commands[id], menu, shortcuts, run, enabled };
}

/**
 * 菜单与快捷键的唯一来源（ARCHITECTURE §7）。文案、顺序与键位以 PRODUCT §6.1 为准。
 * 浏览器保留键（PRODUCT §8.3）一律不注册。
 */
export const COMMANDS: readonly AppCommand[] = [
  // 文件
  cmd('file.new', { menu: 'file', order: 10 }, [{ code: 'KeyN', ctrl: true, alt: true }], (ctx) =>
    ctx.openDialog('new'),
  ),
  cmd(
    'file.newFromClipboard',
    { menu: 'file', order: 15 },
    [{ code: 'KeyV', ctrl: true, alt: true }],
    (ctx) => ctx.newFromClipboard(),
  ),
  cmd('file.open', { menu: 'file', order: 20 }, [{ code: 'KeyO', ctrl: true }], (ctx) =>
    ctx.openDialog('open'),
  ),
  cmd(
    'file.saveProject',
    { menu: 'file', order: 25, separatorBefore: true },
    [],
    (ctx) => ctx.openExport('ops'),
    hasDoc,
  ),
  cmd(
    'file.export',
    { menu: 'file', order: 30 },
    [
      { code: 'KeyS', ctrl: true, shift: true },
      { code: 'KeyS', ctrl: true },
    ],
    (ctx) => ctx.openExport(),
    hasDoc,
  ),

  // 编辑
  cmd(
    'edit.undo',
    { menu: 'edit', order: 10 },
    [{ code: 'KeyZ', ctrl: true }],
    (ctx) => ctx.undo(),
    (ctx) => ctx.canUndo,
  ),
  cmd(
    'edit.redo',
    { menu: 'edit', order: 20 },
    [
      { code: 'KeyZ', ctrl: true, shift: true },
      { code: 'KeyY', ctrl: true },
    ],
    (ctx) => ctx.redo(),
    (ctx) => ctx.canRedo,
  ),
  cmd(
    'edit.contentAwareFill',
    { menu: 'edit', order: 30, separatorBefore: true },
    [
      { code: 'F5', shift: true },
      { code: 'Backspace', shift: true },
    ],
    (ctx) => ctx.startContentAwareFill(),
    (ctx) => canEditActive(ctx) && hasSelection(ctx) && !ctx.contentAwareFillBusy,
  ),
  cmd(
    'edit.copy',
    { menu: 'edit', order: 32 },
    [{ code: 'KeyC', ctrl: true }],
    (ctx) => ctx.copy(),
    (ctx) =>
      ctx.hasDocument && ctx.activeLayerIndex >= 0 && !ctx.activeAdjustment && !ctx.groupFocused,
  ),
  cmd('edit.copyMerged', { menu: 'edit', order: 32.5 }, [], (ctx) => ctx.copyMerged(), hasDoc),
  cmd(
    'edit.cut',
    { menu: 'edit', order: 33 },
    [{ code: 'KeyX', ctrl: true }],
    (ctx) => ctx.cut(),
    canEditActive,
  ),
  {
    ...cmd('edit.paste', { menu: 'edit', order: 34 }, [{ code: 'KeyV', ctrl: true }], (ctx) =>
      ctx.paste(),
    ),
    deferToNative: true,
  },
  {
    id: 'edit.clear',
    label: S.commands['edit.clear'],
    shortcuts: [{ code: 'Delete' }, { code: 'Backspace' }],
    run: (ctx) => ctx.clearSelectedPixels(),
    enabled: (ctx) => canEditActive(ctx) && hasSelection(ctx),
  },
  {
    id: 'edit.fillForeground',
    label: S.commands['edit.fillForeground'],
    shortcuts: [{ code: 'Backspace', alt: true }],
    run: (ctx) => ctx.fillForeground(),
    enabled: canEditActive,
  },
  cmd(
    'edit.freeTransform',
    { menu: 'edit', order: 40, separatorBefore: true },
    [{ code: 'KeyT', ctrl: true, alt: true }],
    (ctx) => ctx.startFreeTransform(),
    canEditActive,
  ),

  // 图像
  cmd(
    'image.canvasSize',
    { menu: 'image', order: 10 },
    [{ code: 'KeyC', ctrl: true, alt: true }],
    (ctx) => ctx.openDialog('canvasSize'),
    hasDoc,
  ),
  cmd(
    'image.imageSize',
    { menu: 'image', order: 20 },
    [{ code: 'KeyI', ctrl: true, alt: true }],
    (ctx) => ctx.openDialog('imageSize'),
    hasDoc,
  ),
  cmd(
    'image.brightnessContrast',
    { menu: 'image', order: 30, separatorBefore: true },
    [],
    (ctx) => ctx.openFilter('brightnessContrast'),
    canEditActive,
  ),
  cmd(
    'image.hueSaturation',
    { menu: 'image', order: 40 },
    [{ code: 'KeyU', ctrl: true }],
    (ctx) => ctx.openFilter('hueSaturation'),
    canEditActive,
  ),
  cmd(
    'image.desaturate',
    { menu: 'image', order: 50 },
    [{ code: 'KeyU', ctrl: true, shift: true }],
    (ctx) => ctx.applyColorAdjust('desaturate'),
    canEditActive,
  ),
  cmd(
    'image.invert',
    { menu: 'image', order: 60 },
    [{ code: 'KeyI', ctrl: true }],
    (ctx) => ctx.applyColorAdjust('invert'),
    canEditActive,
  ),

  // 图层
  cmd(
    'layer.duplicate',
    { menu: 'layer', order: 10 },
    [{ code: 'KeyJ', ctrl: true }],
    (ctx) => ctx.duplicateLayer(),
    (ctx) => ctx.hasDocument && ctx.activeLayerIndex >= 0 && !ctx.groupFocused,
  ),
  cmd(
    'layer.duplicateTo',
    { menu: 'layer', order: 20 },
    [],
    (ctx) => ctx.openDialog('duplicateTo'),
    (ctx) => ctx.hasDocument && ctx.activeLayerIndex >= 0 && !ctx.groupFocused,
  ),
  cmd(
    'layer.new',
    { menu: 'layer', order: 30 },
    [{ code: 'KeyN', ctrl: true, shift: true, alt: true }],
    (ctx) => ctx.newLayer(),
    hasDoc,
  ),
  cmd('layer.adjustment', { menu: 'layer', order: 31 }, [], (ctx) => ctx.newAdjustment(), hasDoc),
  cmd(
    'layer.group',
    { menu: 'layer', order: 32 },
    [{ code: 'KeyG', ctrl: true }],
    (ctx) => ctx.groupLayers(),
    (ctx) => ctx.canGroupLayers,
  ),
  cmd(
    'layer.ungroup',
    { menu: 'layer', order: 34 },
    [{ code: 'KeyG', ctrl: true, shift: true }],
    (ctx) => ctx.ungroupLayers(),
    (ctx) => ctx.canUngroupLayers,
  ),
  cmd(
    'layer.mergeDown',
    { menu: 'layer', order: 40, separatorBefore: true },
    [{ code: 'KeyE', ctrl: true }],
    (ctx) => ctx.mergeDown(),
    (ctx) => ctx.hasDocument && !ctx.groupFocused && ctx.canMergeDown,
  ),
  cmd(
    'layer.mergeVisible',
    { menu: 'layer', order: 50 },
    [{ code: 'KeyE', ctrl: true, shift: true }],
    (ctx) => ctx.mergeVisible(),
    (ctx) => ctx.hasDocument && ctx.layerCount > 1 && ctx.hasVisibleLayer && !ctx.hasLockedLayer,
  ),
  cmd(
    'layer.stampVisible',
    { menu: 'layer', order: 55 },
    [{ code: 'KeyE', ctrl: true, shift: true, alt: true }],
    (ctx) => ctx.stampVisible(),
    (ctx) => ctx.hasDocument && ctx.hasVisibleLayer,
  ),
  cmd(
    'layer.rasterize',
    { menu: 'layer', order: 60, separatorBefore: true },
    [],
    (ctx) => ctx.rasterizeLayer(),
    (ctx) => canEditActive(ctx) && ctx.activeLayerIsText,
  ),

  // 选择
  cmd(
    'select.all',
    { menu: 'select', order: 5 },
    [{ code: 'KeyA', ctrl: true }],
    (ctx) => ctx.selectAll(),
    hasDoc,
  ),
  cmd(
    'select.deselect',
    { menu: 'select', order: 10 },
    [{ code: 'KeyD', ctrl: true }],
    (ctx) => ctx.deselect(),
    hasSelection,
  ),
  cmd(
    'select.inverse',
    { menu: 'select', order: 20 },
    [
      { code: 'KeyI', ctrl: true, shift: true },
      { code: 'F7', shift: true },
    ],
    (ctx) => ctx.invertSelection(),
    hasSelection,
  ),
  cmd(
    'select.feather',
    { menu: 'select', order: 30, separatorBefore: true },
    [{ code: 'F6', shift: true }],
    (ctx) => ctx.openDialog('featherSelection'),
    hasSelection,
  ),
  cmd(
    'select.modify',
    { menu: 'select', order: 40 },
    [],
    (ctx) => ctx.openDialog('modifySelection'),
    hasSelection,
  ),

  // 特效
  cmd(
    'effects.repeat',
    { menu: 'effects', order: 5 },
    [{ code: 'KeyF', ctrl: true }],
    (ctx) => ctx.repeatEffect(),
    (ctx) => canEditActive(ctx) && ctx.canRepeat,
  ),
  cmd(
    'effects.gaussianBlur',
    { menu: 'effects', order: 10 },
    [],
    (ctx) => ctx.openFilter('gaussianBlur'),
    canEditActive,
  ),
  cmd(
    'effects.sharpen',
    { menu: 'effects', order: 20 },
    [],
    (ctx) => ctx.openFilter('sharpen'),
    canEditActive,
  ),

  // 视口（无菜单项，PRODUCT §5.2）
  {
    id: 'view.zoomIn',
    label: S.commands['view.zoomIn'],
    shortcuts: [
      { code: 'Equal', ctrl: true },
      { code: 'Equal', ctrl: true, shift: true },
      { code: 'NumpadAdd', ctrl: true },
    ],
    run: (ctx) => ctx.zoomIn(),
    enabled: hasDoc,
  },
  {
    id: 'view.zoomOut',
    label: S.commands['view.zoomOut'],
    shortcuts: [
      { code: 'Minus', ctrl: true },
      { code: 'NumpadSubtract', ctrl: true },
    ],
    run: (ctx) => ctx.zoomOut(),
    enabled: hasDoc,
  },
  {
    id: 'view.fitToWindow',
    label: S.commands['view.fitToWindow'],
    shortcuts: [
      { code: 'Digit0', ctrl: true },
      { code: 'Numpad0', ctrl: true },
    ],
    run: (ctx) => ctx.fitToWindow(),
    enabled: hasDoc,
  },
  {
    id: 'view.actualPixels',
    label: S.commands['view.actualPixels'],
    shortcuts: [
      { code: 'Digit0', ctrl: true, alt: true },
      { code: 'Numpad0', ctrl: true, alt: true },
    ],
    run: (ctx) => ctx.actualPixels(),
    enabled: hasDoc,
  },
  {
    id: 'view.togglePanels',
    label: S.commands['view.togglePanels'],
    shortcuts: [{ code: 'Tab' }],
    run: (ctx) => ctx.togglePanels(),
  },
];

export function isEnabled(c: AppCommand, ctx: AppContext): boolean {
  return c.enabled ? c.enabled(ctx) : true;
}
