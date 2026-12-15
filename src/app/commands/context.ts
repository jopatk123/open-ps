import { copyMerged } from '../clipboardActions';
import { computed } from 'vue';
import { isEffectivelyVisible } from '../../document/ops/layerGroups';
import { canGroupCurrent, targetUngroupId } from '../groupActions';
import { useUiStore } from '../stores/ui';
import { useContentAwareFillStore } from '../stores/contentAwareFill';
import { useWorkspaceStore } from '../stores/workspace';
import { isEnabled } from './registry';
import type { AppCommand, AppContext } from './types';

/** 由 store 组装命令上下文（响应式），供菜单与键盘分发共用。 */
export function useAppContext() {
  const workspace = useWorkspaceStore();
  const caf = useContentAwareFillStore();
  const ui = useUiStore();

  const ctx = computed<AppContext>(() => {
    const tab = workspace.activeSummary;
    const index = workspace.activeLayerIndex;
    const active = tab?.layers[index];
    const below = index > 0 ? tab?.layers[index - 1] : undefined;
    return {
      hasDocument: !!tab,
      hasSelection: !!tab?.hasSelection,
      contentAwareFillBusy: !!caf.job,
      canUndo: !!tab?.canUndo,
      canRedo: !!tab?.canRedo,
      undoLabel: tab?.undoLabel,
      redoLabel: tab?.redoLabel,
      layerCount: tab?.layers.length ?? 0,
      hasVisibleLayer:
        tab?.layers.some((layer) => !layer.adjustment && isEffectivelyVisible(layer, tab.groups)) ??
        false,
      activeLayerIndex: index,
      activeLayerIsText: !!active?.isText,
      activeLayerVisible: !!active?.visible,
      activeLayerLocked: !!active?.locked,
      activeAdjustment: !!active?.adjustment,
      layerBelowVisible: !!below?.visible,
      layerBelowLocked: !!below?.locked,
      hasLockedLayer: tab?.layers.some((layer) => layer.locked) ?? false,
      groupFocused: !!tab?.focusedGroupId,
      canGroupLayers: canGroupCurrent(workspace),
      canUngroupLayers: !!targetUngroupId(workspace),
      canMergeDown: !!tab?.canMergeDown,
      openDialog: (id) => ui.openDialog(id),
      openExport: (format) => {
        ui.preferredExportFormat = format ?? null;
        ui.openDialog('export');
      },
      startContentAwareFill: () => workspace.startContentAwareFill(),
      undo: () => workspace.undo(),
      redo: () => workspace.redo(),
      newLayer: () => workspace.createLayer(),
      newAdjustment: () => {
        ui.adjustmentMenu = { x: Math.min(300, window.innerWidth / 3), y: 28 };
      },
      duplicateLayer: () => workspace.duplicateActiveLayer(),
      copy: () => workspace.copy(),
      copyMerged: () => void copyMerged(workspace),
      cut: () => workspace.cut(),
      paste: () => void workspace.paste(),
      newFromClipboard: () => void workspace.createDocumentFromClipboard(),
      selectAll: () => workspace.selectAll(),
      togglePanels: () => ui.togglePanels(),
      zoomIn: () => workspace.zoomIn(),
      zoomOut: () => workspace.zoomOut(),
      fitToWindow: () => workspace.fitToWindow(),
      actualPixels: () => workspace.actualPixels(),
      deselect: () => workspace.deselect(),
      invertSelection: () => workspace.invertSelection(),
      clearSelectedPixels: () => workspace.clearSelectedPixels(),
      fillForeground: () => workspace.fillForeground(),
      mergeDown: () => workspace.mergeDown(),
      mergeVisible: () => workspace.mergeVisible(),
      stampVisible: () => workspace.stampVisible(),
      rasterizeLayer: () => workspace.rasterizeActiveLayer(),
      groupLayers: () => workspace.groupSelectedLayers(),
      ungroupLayers: () => workspace.ungroupCurrent(),
      canRepeat: !!ui.lastEffect,
      repeatEffect: () => {
        const effect = ui.lastEffect;
        if (!effect) return;
        const open = () => {
          ui.repeating = true;
          ui.openDialog(effect.kind);
        };
        if (workspace.confirmRasterization(open, false)) open();
      },
      openFilter: (id) => workspace.openFilter(id),
      applyColorAdjust: (kind) => workspace.applyColorAdjust(kind),
      startFreeTransform: () => workspace.beginFreeTransform(),
    };
  });

  function runCommand(c: AppCommand): boolean {
    if (!isEnabled(c, ctx.value)) return false;
    ui.setOpenMenu(null);
    void c.run(ctx.value);
    return true;
  }

  return { ctx, runCommand };
}
