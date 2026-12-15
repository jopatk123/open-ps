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
  store.commitLayerOpacity();
  const doc = store.activeDocument();
  const layer = doc?.activeLayer;
  if (!doc || !layer || layer.locked || layer.mask || isGroupFocused(doc)) return;
  if (selectedLayerIds(doc).length !== 1) return;
  if (!doc.selection || !selectionIntersectsLayer(layer, doc.selection)) return;
  doc.execute(
    replaceLayerMaskCommand(
      layer,
      projectSelectionToMask(layer, doc.selection),
      S.history.createMask,
    ),
  );
  setMaskEditLayer(doc, layer.id);
  store.replaceSummary(doc.id);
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
