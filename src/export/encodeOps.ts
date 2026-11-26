import type { Document } from '../document/Document';
import { cloneTextSource } from '../document/Layer';
import { readPixels } from '../document/surface';
import { toArrayBuffer, utf8Encode } from './bytes';
import { encodePng } from './png';
import {
  OPS_FEATURE_GROUPS,
  OPS_KIND,
  OPS_SCHEMA_VERSION,
  OPS_SCHEMA_VERSION_GROUPS,
  type OpsManifest,
} from './opsManifest';
import { packZipStore } from './zip';

export async function encodeOps(doc: Document): Promise<Uint8Array> {
  const hasGroups = doc.groups.length > 0;
  const manifest: OpsManifest = {
    schemaVersion: hasGroups ? OPS_SCHEMA_VERSION_GROUPS : OPS_SCHEMA_VERSION,
    kind: OPS_KIND,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    activeLayerId: doc.activeLayerId,
    nextLayerNumber: doc.nextLayerNumber,
    nextGroupNumber: hasGroups ? doc.nextGroupNumber : undefined,
    requiredFeatures: hasGroups ? [OPS_FEATURE_GROUPS] : undefined,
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
    manifest.layers.push({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      locked: layer.locked,
      x: layer.x,
      y: layer.y,
      file,
      text: layer.text ? cloneTextSource(layer.text) : null,
    });
    const pixels = readPixels(layer.surface, {
      x: 0,
      y: 0,
      width: layer.surface.width,
      height: layer.surface.height,
    });
    return { file, pixels };
  });
  const files: { name: string; data: Uint8Array }[] = [];
  snapshots.reverse();
  for (let snapshot = snapshots.pop(); snapshot; snapshot = snapshots.pop()) {
    files.push({ name: snapshot.file, data: await encodePng(snapshot.pixels) });
  }
  files.unshift({ name: 'manifest.json', data: utf8Encode(JSON.stringify(manifest)) });
  return packZipStore(files);
}

export async function encodeOpsBlob(doc: Document): Promise<Blob> {
  const bytes = await encodeOps(doc);
  return new Blob([toArrayBuffer(bytes)], { type: 'application/zip' });
}
