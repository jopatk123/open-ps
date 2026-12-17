import type { Document } from '../document/Document';
import { cloneTextSource } from '../document/Layer';
import { readPixels } from '../document/surface';
import { toArrayBuffer, utf8Encode } from './bytes';
import { encodePng } from './png';
import { grayToPixels } from '../document/ops/layerMask';
import {
  OPS_FEATURE_PATH,
  OPS_FEATURE_GROUPS,
  OPS_FEATURE_ADJUSTMENTS,
  OPS_SCHEMA_VERSION_ADJUSTMENTS,
  OPS_FEATURE_MASKS,
  OPS_KIND,
  OPS_SCHEMA_VERSION,
  OPS_SCHEMA_VERSION_GROUPS,
  type OpsManifest,
} from './opsManifest';
import { packZipStore } from './zip';

export async function encodeOps(doc: Document): Promise<Uint8Array> {
  const hasGroups = doc.groups.length > 0;
  const hasMasks = doc.layers.some((layer) => !!layer.mask);
  const adjusted = doc.layers.some((l) => l.adjustment);
  const requiredFeatures = [
    ...(doc.workPath ? [OPS_FEATURE_PATH] : []),
    ...(adjusted ? [OPS_FEATURE_ADJUSTMENTS] : []),
    ...(hasGroups ? [OPS_FEATURE_GROUPS] : []),
    ...(hasMasks ? [OPS_FEATURE_MASKS] : []),
  ];
  const manifest: OpsManifest = {
    schemaVersion: adjusted
      ? OPS_SCHEMA_VERSION_ADJUSTMENTS
      : requiredFeatures.length
        ? OPS_SCHEMA_VERSION_GROUPS
        : OPS_SCHEMA_VERSION,
    workPath: doc.workPath ?? undefined,
    kind: OPS_KIND,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    resolution: doc.resolution,
    activeLayerId: doc.activeLayerId,
    nextLayerNumber: doc.nextLayerNumber,
    nextGroupNumber: hasGroups ? doc.nextGroupNumber : undefined,
    requiredFeatures: requiredFeatures.length ? requiredFeatures : undefined,
    layers: [],
    groups: hasGroups
      ? doc.groups.map((group) => ({
          id: group.id,
          name: group.name,
          visible: group.visible,
          memberIds: [...group.memberIds],
        }))
      : undefined,
  };
  // 在第一次异步压缩前读取完整快照，以便所有图层对应同一次编辑。
  const snapshots = doc.layers.map((layer) => {
    const file = `layers/${layer.id}.png`;
    const maskFile = layer.mask ? `masks/${layer.id}.png` : undefined;
    manifest.layers.push({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      locked: layer.locked,
      x: layer.x,
      y: layer.y,
      file: layer.adjustment ? undefined : file,
      ...(layer.adjustment
        ? {
            adjustment: structuredClone(layer.adjustment),
            width: layer.surface.width,
            height: layer.surface.height,
          }
        : {}),
      mask: maskFile,
      text: layer.text ? cloneTextSource(layer.text) : null,
    });
    const pixels = layer.adjustment
      ? null
      : readPixels(layer.surface, {
          x: 0,
          y: 0,
          width: layer.surface.width,
          height: layer.surface.height,
        });
    const mask = layer.mask?.slice();
    return {
      file,
      pixels,
      maskFile,
      mask,
      width: layer.surface.width,
      height: layer.surface.height,
    };
  });
  const files: { name: string; data: Uint8Array }[] = [];
  snapshots.reverse();
  for (let snapshot = snapshots.pop(); snapshot; snapshot = snapshots.pop()) {
    if (snapshot.pixels)
      files.push({ name: snapshot.file, data: await encodePng(snapshot.pixels) });
    if (snapshot.maskFile && snapshot.mask) {
      const { width, height } = snapshot;
      const mask = grayToPixels(snapshot.mask, width, height);
      files.push({ name: snapshot.maskFile, data: await encodePng(mask) });
    }
  }
  files.unshift({ name: 'manifest.json', data: utf8Encode(JSON.stringify(manifest)) });
  return packZipStore(files);
}

export async function encodeOpsBlob(doc: Document): Promise<Blob> {
  const bytes = await encodeOps(doc);
  return new Blob([toArrayBuffer(bytes)], { type: 'application/zip' });
}
