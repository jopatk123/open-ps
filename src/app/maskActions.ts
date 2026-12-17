import type { Selection } from '../document/Selection';
import { useUiStore } from './stores/ui';
import { replaceLayerMaskCommand } from '../document/history/commands/SetLayerMaskCommand';
import { isGroupFocused, setGroupFocus } from '../document/groupSession';
import { selectedLayerIds, setLayerSelection } from '../document/layerSelection';
import {
  invertMaskBytes,
  projectSelectionToMask,
  selectionIntersectsLayer,
} from '../document/ops/layerMask';
import { setMaskEditLayer } from '../document/maskSession';
import type { LayerId } from '../lib/id';
import { S } from './strings';
import type { WorkspaceHost } from './workspaceHost';

export function focusLayerMask(store: WorkspaceHost, layerId: LayerId): void {
  const doc = store.activeDocument();
  const layer = doc?.layerById(layerId);
  if (!doc || !layer) return;
  if (!layer.mask && !layer.adjustment) return;
  store.commitLayerOpacity();
  setGroupFocus(doc, null);
  setLayerSelection(doc, [layerId], layerId);
  doc.selectLayer(layerId);
  setMaskEditLayer(doc, layerId);
  store.replaceSummary(doc.id);
}

export function createMaskFromSelection(store: WorkspaceHost): void {
  const selection = store.activeDocument()?.selection;
  if (selection) applyMask(store, selection);
}

export function createMaskFromPath(store: WorkspaceHost): void {
  const ctx = store.makeToolContext();
  const pen = store.toolManager.penTool();
  if (!ctx || !pen || store.toolManager.activeId !== 'pen') return;
  const selection = pen.selection(ctx);
  if (!selection) return;
  if (applyMask(store, selection)) pen.hide(ctx);
  else useUiStore().showToast(S.options.pathMaskError);
}

function applyMask(store: WorkspaceHost, selection: Selection): boolean {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || layer.locked || layer.mask || isGroupFocused(doc)) return false;
  if (selectedLayerIds(doc).length !== 1) return false;
  if (!selectionIntersectsLayer(layer, selection)) return false;
  doc.execute(
    replaceLayerMaskCommand(layer, projectSelectionToMask(layer, selection), S.history.createMask),
  );
  setMaskEditLayer(doc, layer.id);
  store.replaceSummary(doc.id);
  return true;
}

export function invertActiveMask(store: WorkspaceHost): void {
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || (!layer.mask && !layer.adjustment) || layer.locked || isGroupFocused(doc))
    return;
  const acting = selectedLayerIds(doc);
  if (acting.length !== 1) return;
  doc.execute(
    replaceLayerMaskCommand(
      layer,
      layer.mask
        ? invertMaskBytes(layer.mask)
        : new Uint8Array(layer.surface.width * layer.surface.height),
      S.history.invertMask,
    ),
  );
  setMaskEditLayer(doc, layer.id);
  store.replaceSummary(doc.id);
}
