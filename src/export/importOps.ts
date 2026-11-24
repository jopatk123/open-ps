import { Document } from '../document/Document';
import { Layer } from '../document/Layer';
import { createSurface, writePixels } from '../document/surface';
import { validateDocumentSize } from '../lib/limits';
import { utf8Decode } from './bytes';
import { documentNameFromFileName } from './formats';
import { ImportImageError } from './importImage';
import { parseOpsManifest } from './opsManifest';
import { decodePng, PngError } from './png';
import { unpackZip, ZipError } from './zip';

export async function importOpsBytes(bytes: Uint8Array, fileName?: string): Promise<Document> {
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
    const png = files.get(spec.file);
    if (!png) throw new ImportImageError('decode');
    let pixels;
    try {
      pixels = await decodePng(png);
    } catch (err) {
      if (err instanceof PngError) throw new ImportImageError('decode');
      throw err;
    }
    const surfaceErr = validateDocumentSize(pixels.width, pixels.height);
    if (surfaceErr === 'invalid-size') {
      throw new ImportImageError('invalid-size', pixels.width, pixels.height);
    }
    if (surfaceErr === 'too-many-pixels') {
      throw new ImportImageError('too-many-pixels', pixels.width, pixels.height);
    }
    const surface = createSurface(pixels.width, pixels.height);
    writePixels(surface, pixels, 0, 0);
    layers.push(
      new Layer({
        id: spec.id,
        name: spec.name,
        width: pixels.width,
        height: pixels.height,
        visible: spec.visible,
        opacity: spec.opacity,
        blendMode: spec.blendMode,
        x: spec.x,
        y: spec.y,
        surface,
        text: spec.text ?? undefined,
      }),
    );
  }

  const name = fileName ? documentNameFromFileName(fileName) : manifest.name;
  return new Document({
    name,
    width: manifest.width,
    height: manifest.height,
    layers,
    activeLayerId: manifest.activeLayerId,
    nextLayerNumber: manifest.nextLayerNumber,
  });
}

export async function importOpsFile(file: File): Promise<Document> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return importOpsBytes(bytes, file.name);
}
