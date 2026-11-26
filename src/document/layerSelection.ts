import type { LayerId } from '../lib/id';
import type { Document } from './Document';

interface LayerSelectionState {
  selected: LayerId[];
  anchorId: LayerId;
}

const states = new WeakMap<Document, LayerSelectionState>();

function liveIds(doc: Document): Set<LayerId> {
  return new Set(doc.layers.map((layer) => layer.id));
}

export function syncLayerSelection(doc: Document): LayerId[] {
  const live = liveIds(doc);
  const active = live.has(doc.activeLayerId) ? doc.activeLayerId : '';
  let state = states.get(doc);
  if (!state) {
    state = { selected: active ? [active] : [], anchorId: active };
    states.set(doc, state);
    return state.selected;
  }
  state.selected = state.selected.filter((id) => live.has(id));
  if (!live.has(state.anchorId)) state.anchorId = active;
  if (!active || !state.selected.includes(active)) {
    state.selected = active ? [active] : [];
    state.anchorId = active;
  }
  return state.selected;
}

export function selectedLayerIds(doc: Document): readonly LayerId[] {
  return syncLayerSelection(doc);
}

export function layerSelectAnchor(doc: Document): LayerId {
  syncLayerSelection(doc);
  return states.get(doc)?.anchorId ?? doc.activeLayerId;
}

export function setLayerSelection(doc: Document, ids: readonly LayerId[], anchorId: LayerId): void {
  const live = liveIds(doc);
  let selected = [...new Set(ids.filter((id) => live.has(id)))];
  if (selected.length === 0 && live.has(doc.activeLayerId)) selected = [doc.activeLayerId];
  states.set(doc, {
    selected,
    anchorId: live.has(anchorId) ? anchorId : (selected[0] ?? doc.activeLayerId),
  });
}

export function actingLayerIds(doc: Document, layerId: LayerId): LayerId[] {
  const selected = syncLayerSelection(doc);
  return selected.includes(layerId) ? [...selected] : [layerId];
}
