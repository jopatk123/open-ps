import { Document } from '../document/Document';
import { Layer } from '../document/Layer';
import { LayerGroup } from '../document/LayerGroup';
import { pixelsToGray } from '../document/ops/layerMask';
import { createSurface, writePixels } from '../document/surface';
import { validateDocumentSize } from '../lib/limits';
import type { DocumentId } from '../lib/id';
import { utf8Decode } from './bytes';
import { documentNameFromFileName } from './formats';
import { ImportImageError } from './importImage';
import { parseOpsManifest } from './opsManifest';
import { decodePng, PngError } from './png';
import { unpackZip, ZipError } from './zip';

export async function importOpsBytes(
  bytes: Uint8Array,
  { fileName, documentId }: { fileName?: string; documentId?: DocumentId } = {},
): Promise<Document> {
  let entries;
  try {
    entries = await unpackZip(bytes);
  } catch (err) {
    if (err instanceof ZipError) throw new ImportImageError('decode');
    throw err;
  }
  const files = new Map(entries.map((entry) => [entry.name, entry.data]));
  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) throw new ImportImageError('decode');
  let manifest;
  try {
    manifest = parseOpsManifest(utf8Decode(manifestBytes));
  } catch {
    throw new ImportImageError('decode');
  }
  const sizeErr = validateDocumentSize(manifest.width, manifest.height);
  if (sizeErr === 'invalid-size') {
    throw new ImportImageError('invalid-size', manifest.width, manifest.height);
  }
  if (sizeErr === 'too-many-pixels') {
    throw new ImportImageError('too-many-pixels', manifest.width, manifest.height);
  }

  const layers: Layer[] = [];
  for (const spec of manifest.layers) {
    let surface;
    let width = spec.width!,
      height = spec.height!;
    if (!spec.adjustment) {
      const png = files.get(spec.file!);
      if (!png) throw new ImportImageError('decode');
      let pixels;
      try {
        pixels = await decodePng(png);
      } catch (err) {
        if (err instanceof PngError) throw new ImportImageError('decode');
        throw err;
      }
      width = pixels.width;
      height = pixels.height;
      surface = createSurface(width, height);
      writePixels(surface, pixels, 0, 0);
    }
    let mask: Uint8Array | undefined;
    if (spec.mask) {
      const maskPng = files.get(spec.mask);
      if (!maskPng) throw new ImportImageError('decode');
      let maskPixels;
      try {
        maskPixels = await decodePng(maskPng);
      } catch (err) {
        if (err instanceof PngError) throw new ImportImageError('decode');
        throw err;
      }
      if (maskPixels.width !== width || maskPixels.height !== height) {
        throw new ImportImageError('decode');
      }
      mask = pixelsToGray(maskPixels);
    }
    layers.push(
      new Layer({
        id: spec.id,
        name: spec.name,
        width,
        height,
        adjustment: spec.adjustment,
        visible: spec.visible,
        opacity: spec.opacity,
        blendMode: spec.blendMode,
        locked: spec.locked,
        x: spec.x,
        y: spec.y,
        surface,
        mask,
        text: spec.text ?? undefined,
      }),
    );
  }

  const name = fileName ? documentNameFromFileName(fileName) : manifest.name;
  return new Document({
    id: documentId,
    name,
    workPath: manifest.workPath,
    width: manifest.width,
    height: manifest.height,
    resolution: manifest.resolution,
    layers,
    groups: (manifest.groups ?? []).map(
      (group) =>
        new LayerGroup({
          id: group.id,
          name: group.name,
          visible: group.visible,
          memberIds: group.memberIds,
        }),
    ),
    activeLayerId: manifest.activeLayerId,
    nextLayerNumber: manifest.nextLayerNumber,
    nextGroupNumber: manifest.nextGroupNumber,
  });
}

export async function importOpsFile(file: File): Promise<Document> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return importOpsBytes(bytes, { fileName: file.name });
}
