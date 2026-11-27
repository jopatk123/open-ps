import {
  isValidResolution,
  normalizeResolution,
  pixelsPerMeterToResolution,
  resolutionToPixelsPerMeter,
} from '../lib/units';
import { concatBytes } from './bytes';
import { pngChunk } from './png';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JFIF_ID = [0x4a, 0x46, 0x49, 0x46, 0x00];
const PHYS_UNIT_METER = 1;
const JFIF_UNIT_INCH = 1;
const JFIF_UNIT_CM = 2;

type PngChunkRef = { type: string; start: number; end: number; data: Uint8Array };

/** 写入 pHYs（像素/米），替换已有的 pHYs；结构异常时原样返回。 */
export function setPngResolution(bytes: Uint8Array, resolution: number): Uint8Array {
  const chunks = pngChunks(bytes);
  if (!chunks || chunks[0]?.type !== 'IHDR') return bytes;
  const ppm = resolutionToPixelsPerMeter(resolution);
  const phys = new Uint8Array(9);
  const view = new DataView(phys.buffer);
  view.setUint32(0, ppm);
  view.setUint32(4, ppm);
  phys[8] = PHYS_UNIT_METER;
  const parts = [bytes.subarray(0, chunks[0].end), pngChunk('pHYs', phys)];
  for (const chunk of chunks.slice(1)) {
    if (chunk.type !== 'pHYs') parts.push(bytes.subarray(chunk.start, chunk.end));
  }
  return concatBytes(parts);
}

/** 只需读到 IDAT 之前，传入文件开头的一段即可。 */
export function readPngResolution(bytes: Uint8Array): number | null {
  for (const chunk of pngChunks(bytes, 'IDAT') ?? []) {
    if (chunk.type !== 'pHYs' || chunk.data.length !== 9) continue;
    if (chunk.data[8] !== PHYS_UNIT_METER) return null;
    const ppm = new DataView(chunk.data.buffer, chunk.data.byteOffset, 9).getUint32(0);
    return validOrNull(pixelsPerMeterToResolution(ppm));
  }
  return null;
}

/** 写入 JFIF APP0 的像素/英寸；没有 JFIF 段时在 SOI 后插入一段。 */
export function setJpegResolution(bytes: Uint8Array, resolution: number): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const dpi = Math.max(1, Math.min(0xffff, Math.round(resolution)));
  const app0 = findJfif(bytes);
  if (app0 !== null) {
    const out = bytes.slice();
    writeJfifDensity(out, app0, dpi);
    return out;
  }
  const segment = new Uint8Array([
    0xff,
    0xe0,
    0x00,
    0x10,
    ...JFIF_ID,
    0x01,
    0x01,
    0,
    0,
    0,
    0,
    0,
    0x00,
    0x00,
  ]);
  writeJfifDensity(segment, 0, dpi);
  return concatBytes([bytes.subarray(0, 2), segment, bytes.subarray(2)]);
}

export function readJpegResolution(bytes: Uint8Array): number | null {
  const app0 = findJfif(bytes);
  if (app0 === null) return null;
  const unit = bytes[app0 + 11];
  const density = (bytes[app0 + 12]! << 8) | bytes[app0 + 13]!;
  if (unit === JFIF_UNIT_INCH) return validOrNull(density);
  if (unit === JFIF_UNIT_CM) return validOrNull(normalizeResolution(density * 2.54));
  return null;
}

/** 按文件头识别 PNG / JPEG 并读取分辨率。 */
export function readImageResolution(bytes: Uint8Array): number | null {
  if (bytes[0] === 0x89) return readPngResolution(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return readJpegResolution(bytes);
  return null;
}

function validOrNull(resolution: number): number | null {
  return isValidResolution(resolution) ? resolution : null;
}

/**
 * 列出 PNG 块。给出 stopBefore 时只扫描文件头：遇到该块或数据截断即返回已读部分；
 * 否则要求完整读到 IEND。
 */
function pngChunks(bytes: Uint8Array, stopBefore?: string): PngChunkRef[] | null {
  if (bytes.length < 8 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunkRef[] = [];
  const partial = stopBefore ? chunks : null;
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (type === stopBefore) return chunks;
    if (end > bytes.length) return partial;
    chunks.push({
      type,
      start: offset,
      end,
      data: bytes.subarray(offset + 8, offset + 8 + length),
    });
    offset = end;
    if (type === 'IEND') return chunks;
  }
  return partial;
}

/** 返回 APP0 标记（0xFFE0）所在偏移。 */
function findJfif(bytes: Uint8Array): number | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]!;
    if (marker === 0xda || marker === 0xd9) return null;
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (length < 2 || offset + 2 + length > bytes.length) return null;
    if (marker === 0xe0 && length >= 16 && JFIF_ID.every((b, i) => bytes[offset + 4 + i] === b)) {
      return offset;
    }
    offset += 2 + length;
  }
  return null;
}

function writeJfifDensity(out: Uint8Array, app0: number, dpi: number): void {
  out[app0 + 11] = JFIF_UNIT_INCH;
  out[app0 + 12] = dpi >>> 8;
  out[app0 + 13] = dpi & 0xff;
  out[app0 + 14] = dpi >>> 8;
  out[app0 + 15] = dpi & 0xff;
}
