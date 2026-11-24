import type { Document } from '../document/Document';
import { readPixels } from '../document/surface';
import { toArrayBuffer, utf8Encode } from './bytes';
import { encodePng } from './png';
import { OPS_KIND, OPS_SCHEMA_VERSION, type OpsManifest } from './opsManifest';
import { packZipStore } from './zip';

export async function encodeOps(doc: Document): Promise<Uint8Array> {
  const files: { name: string; data: Uint8Array }[] = [];
  const layers: OpsManifest['layers'] = [];
  for (const layer of doc.layers) {
    const file = `layers/${layer.id}.png`;
    const pixels = readPixels(layer.surface, {
      x: 0,
      y: 0,
      width: layer.surface.width,
      height: layer.surface.height,
    });
    files.push({ name: file, data: await encodePng(pixels) });
    layers.push({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      x: layer.x,
      y: layer.y,
      file,
      text: layer.text ?? null,
    });
  }
  const manifest: OpsManifest = {
    schemaVersion: OPS_SCHEMA_VERSION,
    kind: OPS_KIND,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    activeLayerId: doc.activeLayerId,
    nextLayerNumber: doc.nextLayerNumber,
    layers,
  };
  files.unshift({ name: 'manifest.json', data: utf8Encode(JSON.stringify(manifest)) });
  return packZipStore(files);
}

export async function encodeOpsBlob(doc: Document): Promise<Blob> {
  const bytes = await encodeOps(doc);
  return new Blob([toArrayBuffer(bytes)], { type: 'application/zip' });
}
