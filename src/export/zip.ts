import {
  concatBytes,
  transformBytes,
  u16le,
  u32le,
  utf8Encode,
  writeU16le,
  writeU32le,
} from './bytes';
import { crc32 } from './crc32';
import { MAX_PIXELS, MAX_SIDE } from '../lib/limits';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const STORE = 0;
const DEFLATE = 8;
const UTF8_FLAG = 0x0800;
export const MAX_ZIP_ENTRIES = 0xfffe;
const MAX_ZIP_BYTES = 0xfffffffe;
// 最大 RGBA 图层加 PNG 行过滤字节、头部和 Deflate 开销。
const MAX_ENTRY_BYTES = MAX_PIXELS * 4 + MAX_SIDE + 128 * 1024;

export class ZipError extends Error {
  constructor(message = 'zip') {
    super(message);
    this.name = 'ZipError';
  }
}

/** 写入无压缩（Store）ZIP。PNG 本身已压缩，再 Deflate 几乎无收益。 */
export function packZipStore(entries: readonly ZipEntry[]): Uint8Array {
  if (entries.length > MAX_ZIP_ENTRIES) throw new ZipError('too-many-entries');
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = utf8Encode(safeName(entry.name));
    if (name.length > 0xffff) throw new ZipError('name-too-long');
    if (entry.data.byteLength > MAX_ENTRY_BYTES) throw new ZipError('entry-too-large');
    const crc = crc32(entry.data);
    const local = new Uint8Array(30 + name.length + entry.data.length);
    writeU32le(local, 0, LOCAL_SIG);
    writeU16le(local, 4, 20);
    writeU16le(local, 6, UTF8_FLAG);
    writeU16le(local, 8, STORE);
    writeU32le(local, 14, crc);
    writeU32le(local, 18, entry.data.length);
    writeU32le(local, 22, entry.data.length);
    writeU16le(local, 26, name.length);
    local.set(name, 30);
    local.set(entry.data, 30 + name.length);
    locals.push(local);

    const central = new Uint8Array(46 + name.length);
    writeU32le(central, 0, CENTRAL_SIG);
    writeU16le(central, 4, 20);
    writeU16le(central, 6, 20);
    writeU16le(central, 8, UTF8_FLAG);
    writeU16le(central, 10, STORE);
    writeU32le(central, 16, crc);
    writeU32le(central, 20, entry.data.length);
    writeU32le(central, 24, entry.data.length);
    writeU16le(central, 28, name.length);
    writeU32le(central, 42, offset);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length;
  }

  const cd = concatBytes(centrals);
  const eocd = new Uint8Array(22);
  writeU32le(eocd, 0, EOCD_SIG);
  writeU16le(eocd, 8, entries.length);
  writeU16le(eocd, 10, entries.length);
  writeU32le(eocd, 12, cd.length);
  writeU32le(eocd, 16, offset);
  if (offset + cd.length + eocd.length > MAX_ZIP_BYTES) throw new ZipError('too-large');
  return concatBytes([...locals, cd, eocd]);
}

export async function unpackZip(bytes: Uint8Array): Promise<ZipEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(bytes, view);
  const count = u16le(view, eocd + 10);
  const cdSize = u32le(view, eocd + 12);
  const cdOffset = u32le(view, eocd + 16);
  if (count > MAX_ZIP_ENTRIES) throw new ZipError('too-many-entries');
  const cdEnd = cdOffset + cdSize;
  if (cdEnd !== eocd) throw new ZipError('central');

  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let cursor = cdOffset;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > cdEnd || u32le(view, cursor) !== CENTRAL_SIG) {
      throw new ZipError('central');
    }
    const method = u16le(view, cursor + 10);
    const crc = u32le(view, cursor + 16);
    const compressed = u32le(view, cursor + 20);
    const uncompressed = u32le(view, cursor + 24);
    const nameLen = u16le(view, cursor + 28);
    const extraLen = u16le(view, cursor + 30);
    const commentLen = u16le(view, cursor + 32);
    const localOffset = u32le(view, cursor + 42);
    const nameStart = cursor + 46;
    cursor = nameStart + nameLen + extraLen + commentLen;
    if (cursor > cdEnd) throw new ZipError('truncated');
    const name = safeName(
      new TextDecoder('utf-8').decode(bytes.subarray(nameStart, nameStart + nameLen)),
    );
    if (names.has(name)) throw new ZipError('duplicate');
    names.add(name);

    const data = await readLocal(
      bytes.subarray(0, cdOffset),
      view,
      localOffset,
      method,
      compressed,
      uncompressed,
      crc,
    );
    entries.push({ name, data });
  }
  if (cursor !== cdEnd) throw new ZipError('central');
  return entries;
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= start; i--) {
    if (u32le(view, i) === EOCD_SIG && i + 22 + u16le(view, i + 20) === bytes.length) return i;
  }
  throw new ZipError('eocd');
}

async function readLocal(
  bytes: Uint8Array,
  view: DataView,
  offset: number,
  method: number,
  compressed: number,
  uncompressed: number,
  crc: number,
): Promise<Uint8Array> {
  if (offset + 30 > bytes.length || u32le(view, offset) !== LOCAL_SIG) {
    throw new ZipError('local');
  }
  const nameLen = u16le(view, offset + 26);
  const extraLen = u16le(view, offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const packed = bytes.subarray(dataStart, dataStart + compressed);
  if (packed.length !== compressed) throw new ZipError('truncated');
  if (uncompressed > MAX_ENTRY_BYTES) throw new ZipError('entry-too-large');

  let raw: Uint8Array;
  if (method === STORE) {
    raw = packed;
  } else if (method === DEFLATE) {
    try {
      raw = await transformBytes(new DecompressionStream('deflate-raw'), packed, uncompressed);
    } catch {
      throw new ZipError('inflate');
    }
  } else {
    throw new ZipError('method');
  }
  if (raw.length !== uncompressed) throw new ZipError('size');
  if (crc32(raw) !== crc) throw new ZipError('crc');
  return raw;
}

function safeName(name: string): string {
  const normalized = name.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.startsWith('/')) {
    throw new ZipError('path');
  }
  return normalized;
}
