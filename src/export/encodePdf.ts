import { DEFAULT_RESOLUTION, isValidResolution } from '../lib/units';
import { concatBytes } from './bytes';

const encoder = new TextEncoder();

function ascii(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

/** PDF 数值保留 4 位小数，去掉末尾的 0。 */
function pdfNumber(value: number): string {
  return String(Math.round(value * 10000) / 10000);
}

/**
 * 把一份 JPEG 写成 PDF 1.4 单页：Catalog / Pages / Page / DCTDecode XObject。
 * 页面尺寸按分辨率换算为点（1 点 = 1/72 英寸）。
 */
function pdfParts<T extends Blob | Uint8Array>(
  jpeg: T,
  width: number,
  height: number,
  resolution = DEFAULT_RESOLUTION,
) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('invalid pdf page size');
  }
  if (!isValidResolution(resolution)) throw new RangeError('invalid pdf resolution');
  const length = jpeg instanceof Blob ? jpeg.size : jpeg.byteLength;

  const pageW = pdfNumber((width * 72) / resolution);
  const pageH = pdfNumber((height * 72) / resolution);
  const content = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  const objects = [
    ascii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
    ascii('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
    ascii(
      '3 0 obj\n' +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        '/Resources << /ProcSet [/PDF /ImageC] /XObject << /Im0 4 0 R >> >> ' +
        '/Contents 5 0 R >>\nendobj\n',
    ),
    [
      ascii(
        '4 0 obj\n' +
          `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ' +
          `/Length ${length} >>\nstream\n`,
      ),
      jpeg,
      ascii('\nendstream\nendobj\n'),
    ],
    ascii(`5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`),
  ];

  const header = new Uint8Array([...ascii('%PDF-1.4\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);
  const parts: (Uint8Array<ArrayBuffer> | T)[] = [header];
  const offsets = [0];
  let offset = header.length;
  for (const object of objects) {
    offsets.push(offset);
    for (const part of Array.isArray(object) ? object : [object]) {
      parts.push(part);
      offset += part instanceof Blob ? part.size : part.byteLength;
    }
  }

  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= objects.length; id++) {
    xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  parts.push(ascii(xref));
  return parts;
}

export function encodeJpegBytesAsPdf(
  jpeg: Uint8Array,
  width: number,
  height: number,
  resolution = DEFAULT_RESOLUTION,
): Uint8Array {
  if (!isJpeg(jpeg)) throw new TypeError('not a jpeg');
  return concatBytes(pdfParts(jpeg, width, height, resolution));
}

export async function encodeJpegAsPdf(
  jpeg: Blob,
  width: number,
  height: number,
  resolution = DEFAULT_RESOLUTION,
): Promise<Blob> {
  // 只读取文件头，JPEG 主体直接作为 Blob 的一段拼接。
  const signature = new Uint8Array(await jpeg.slice(0, 2).arrayBuffer());
  if (!isJpeg(signature)) throw new TypeError('not a jpeg');
  return new Blob(pdfParts(jpeg, width, height, resolution), { type: 'application/pdf' });
}
