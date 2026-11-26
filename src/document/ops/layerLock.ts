export function layerLocked(layer: { locked?: boolean } | null | undefined): boolean {
  return layer?.locked === true;
}

export function idsHaveLocked(
  layers: readonly { id: string; locked?: boolean }[],
  ids: readonly string[],
): boolean {
  if (ids.length === 0) return false;
  const selected = new Set(ids);
  return layers.some((layer) => selected.has(layer.id) && layerLocked(layer));
}

export function canEditLayerPixels(layer: { locked?: boolean } | null | undefined): boolean {
  return !!layer && !layerLocked(layer);
}

export function canReorderLayerIds(
  layers: readonly { id: string; locked?: boolean }[],
  ids: readonly string[],
): boolean {
  return ids.length > 0 && !idsHaveLocked(layers, ids);
}

export function canDeleteLayerIds(
  layers: readonly { id: string; locked?: boolean }[],
  ids: readonly string[],
): boolean {
  return layers.length > 1 && ids.length > 0 && !idsHaveLocked(layers, ids);
}
