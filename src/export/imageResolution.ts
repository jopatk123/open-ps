import {
  isValidResolution,
  MAX_RESOLUTION,
  MIN_RESOLUTION,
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
const HEADER_WINDOW_BYTES = 64 * 1024;

/** 写入 pHYs（像素/米），替换已有的 pHYs；结构异常时原样返回。 */
export function setPngResolution(bytes: Uint8Array, resolution: number): Uint8Array {
  if (!hasPngSignature(bytes)) return bytes;
  const first = pngChunkHeader(bytes, PNG_SIGNATURE.length);
  if (!first || first.type !== 'IHDR' || first.end > bytes.length) return bytes;
  const ppm = resolutionToPixelsPerMeter(resolution);
  const phys = new Uint8Array(9);
  const view = new DataView(phys.buffer);
  view.setUint32(0, ppm);
  view.setUint32(4, ppm);
  phys[8] = PHYS_UNIT_METER;
  const parts = [bytes.subarray(0, first.end), pngChunk('pHYs', phys)];
  let offset = first.end;
  for (let chunk = pngChunkHeader(bytes, offset); chunk; chunk = pngChunkHeader(bytes, offset)) {
    if (chunk.end > bytes.length) break;
    if (chunk.type !== 'pHYs') parts.push(bytes.subarray(offset, chunk.end));
    if (chunk.type === 'IEND') return concatBytes(parts);
    offset = chunk.end;
  }
  return bytes;
}

/** 跳过无关数据块，只读到第一个 IDAT 之前。 */
async function readPngResolution(file: Blob, head: Uint8Array): Promise<number | null> {
  let window = head;
  let windowStart = 0;
  let offset = PNG_SIGNATURE.length;
  while (offset + 8 <= file.size) {
    let localOffset = offset - windowStart;
    if (localOffset + 8 > window.length) {
      windowStart = offset;
      window = await readWindow(file, offset);
      localOffset = 0;
    }
    const chunk = pngChunkHeader(window, localOffset)!;
    if (chunk.type === 'IDAT' || chunk.type === 'IEND') break;
    const end = windowStart + chunk.end;
    if (end > file.size) break;
    if (chunk.type === 'pHYs' && chunk.length === 9) {
      const start = localOffset + 8;
      const data =
        start + 9 <= window.length
          ? window.subarray(start, start + 9)
          : new Uint8Array(await file.slice(offset + 8, offset + 17).arrayBuffer());
      if (data[8] !== PHYS_UNIT_METER) return null;
      const ppm = new DataView(data.buffer, data.byteOffset, 9).getUint32(0);
      // 像素/米是整数，合法的分辨率边界换算后可能略微越界。
      if (
        ppm < resolutionToPixelsPerMeter(MIN_RESOLUTION) ||
        ppm > resolutionToPixelsPerMeter(MAX_RESOLUTION)
      )
        return null;
      return Math.max(MIN_RESOLUTION, Math.min(MAX_RESOLUTION, pixelsPerMeterToResolution(ppm)));
    }
    offset = end;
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
export async function readImageResolution(file: Blob): Promise<number | null> {
  const head = await readWindow(file, 0);
  return hasPngSignature(head) ? readPngResolution(file, head) : readJpegResolution(head);
}

function validOrNull(resolution: number): number | null {
  return isValidResolution(resolution) ? resolution : null;
}

async function readWindow(file: Blob, offset: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(offset, offset + HEADER_WINDOW_BYTES).arrayBuffer());
}

function hasPngSignature(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

function pngChunkHeader(bytes: Uint8Array, offset: number) {
  if (offset + 8 > bytes.length) return null;
  const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
  const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
  return { length, type, end: offset + 12 + length };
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
