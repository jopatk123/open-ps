import { concatBytes, transformBytes, utf8Encode } from './bytes';
import { crc32 } from './crc32';
import { validateDocumentSize } from '../lib/limits';
import type { PixelBlock } from '../document/surface';

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export class PngError extends Error {
  constructor(message = 'png') {
    super(message);
    this.name = 'PngError';
  }
}

export async function encodePng(pixels: PixelBlock): Promise<Uint8Array> {
  const { width, height, data } = pixels;
  if (validateDocumentSize(width, height)) throw new PngError('size');
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const dest = y * (1 + stride);
    raw[dest] = 0;
    raw.set(data.subarray(y * stride, (y + 1) * stride), dest + 1);
  }
  const ihdr = new Uint8Array(13);
  writeU32be(ihdr, 0, width);
  writeU32be(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = await zlibDeflate(raw);
  return concatBytes([
    SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

export async function decodePng(bytes: Uint8Array): Promise<PixelBlock> {
  if (bytes.length < 8 || !startsWith(bytes, SIGNATURE)) throw new PngError('signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  let interlace = 0;
  const idat: Uint8Array[] = [];
  let ended = false;
  while (offset + 12 <= bytes.length) {
    const length = readU32be(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    if (offset + 12 + length > bytes.length) throw new PngError('truncated');
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const crc = readU32be(bytes, offset + 8 + length);
    if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) !== crc) throw new PngError('crc');
    if (offset === 8 && type !== 'IHDR') throw new PngError('ihdr');
    if (type === 'IHDR') {
      if (offset !== 8 || length !== 13 || data[10] !== 0 || data[11] !== 0)
        throw new PngError('ihdr');
      width = readU32be(data, 0);
      height = readU32be(data, 4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      if (length !== 0) throw new PngError('iend');
      ended = true;
      break;
    }
    offset += 12 + length;
  }
  if (!ended || idat.length === 0) throw new PngError('truncated');
  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
    throw new PngError('unsupported');
  }
  if (validateDocumentSize(width, height)) throw new PngError('size');
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const expected = height * (1 + stride);
  let inflated: Uint8Array;
  try {
    inflated = await transformBytes(
      new DecompressionStream('deflate'),
      concatBytes(idat),
      expected,
    );
  } catch {
    throw new PngError('inflate');
  }
  if (inflated.length !== expected) throw new PngError('size');
  const rgba = new Uint8ClampedArray(width * height * 4);
  let prev: Uint8Array = new Uint8Array(stride);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[src++]!;
    const row = inflated.subarray(src, src + stride);
    src += stride;
    const recon = unfilter(filter, row, prev, bpp);
    prev = recon;
    if (bpp === 4) {
      rgba.set(recon, y * width * 4);
    } else {
      for (let x = 0; x < width; x++) {
        const i = y * width * 4 + x * 4;
        const j = x * 3;
        rgba[i] = recon[j]!;
        rgba[i + 1] = recon[j + 1]!;
        rgba[i + 2] = recon[j + 2]!;
        rgba[i + 3] = 255;
      }
    }
  }
  return { data: rgba, width, height };
}

export function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32be(out, 0, data.length);
  out.set(utf8Encode(type), 4);
  out.set(data, 8);
  writeU32be(out, 8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function unfilter(filter: number, row: Uint8Array, prev: Uint8Array, bpp: number): Uint8Array {
  const out = new Uint8Array(row.length);
  for (let i = 0; i < row.length; i++) {
    const x = row[i]!;
    const a = i >= bpp ? out[i - bpp]! : 0;
    const b = prev[i]!;
    const c = i >= bpp ? prev[i - bpp]! : 0;
    let val = x;
    if (filter === 1) val = x + a;
    else if (filter === 2) val = x + b;
    else if (filter === 3) val = x + ((a + b) >> 1);
    else if (filter === 4) val = x + paeth(a, b, c);
    else if (filter !== 0) throw new PngError('filter');
    out[i] = val & 0xff;
  }
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

async function zlibDeflate(data: Uint8Array): Promise<Uint8Array> {
  return transformBytes(new CompressionStream('deflate'), data);
}

function startsWith(bytes: Uint8Array, prefix: Uint8Array): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (bytes[i] !== prefix[i]) return false;
  return true;
}

function writeU32be(out: Uint8Array, offset: number, value: number): void {
  out[offset] = (value >>> 24) & 0xff;
  out[offset + 1] = (value >>> 16) & 0xff;
  out[offset + 2] = (value >>> 8) & 0xff;
  out[offset + 3] = value & 0xff;
}

function readU32be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}
