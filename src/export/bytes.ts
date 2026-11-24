const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  return encoder.encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function u16le(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

export function u32le(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

export function writeU16le(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

export async function transformBytes(
  stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> },
  input: Uint8Array,
  maxOutputBytes = Infinity,
): Promise<Uint8Array> {
  const reader = stream.readable.getReader();
  const reading = (async () => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return concatBytes(chunks);
        size += value.length;
        if (size > maxOutputBytes) {
          await reader.cancel();
          throw new RangeError('stream-output-too-large');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  })();
  const writing = (async () => {
    const writer = stream.writable.getWriter();
    try {
      await writer.write(toArrayBuffer(input));
      await writer.close();
    } finally {
      writer.releaseLock();
    }
  })();
  const [output] = await Promise.all([reading, writing]);
  return output;
}

export function writeU32le(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
  out[offset + 2] = (value >>> 16) & 0xff;
  out[offset + 3] = (value >>> 24) & 0xff;
}
