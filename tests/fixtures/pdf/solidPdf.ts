/** 生成实色矩形页的最小 PDF 1.4，供单元与端到端测试使用。 */

export function buildSolidPdf(
  pages: { widthPt: number; heightPt: number; rgb: [number, number, number]; redStamp?: boolean }[],
): Uint8Array {
  if (pages.length === 0) throw new Error('need pages');
  const encoder = new TextEncoder();
  const chunks: { id: number; body: string }[] = [];
  const pageCount = pages.length;
  const kids: number[] = [];
  let nextId = 3;
  for (let i = 0; i < pageCount; i++) {
    const page = pages[i]!;
    const contentId = nextId++;
    const pageId = nextId++;
    kids.push(pageId);
    const [r, g, b] = page.rgb.map((c) => (c / 255).toFixed(4)) as [string, string, string];
    const stream = `q\n${r} ${g} ${b} rg\n0 0 ${page.widthPt} ${page.heightPt} re\nf\nQ\n`;
    chunks.push({
      id: contentId,
      body: `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    });
    let annotations = '';
    if (page.redStamp) {
      const stampId = nextId++;
      const appearanceId = nextId++;
      const appearance = '1 0 0 rg 0 0 36 36 re f\n';
      annotations = `/Annots [${stampId} 0 R] `;
      chunks.push(
        {
          id: stampId,
          body: `<< /Type /Annot /Subtype /Stamp /Rect [18 18 54 54] /F 4 /AP << /N ${appearanceId} 0 R >> >>`,
        },
        {
          id: appearanceId,
          body: `<< /Type /XObject /Subtype /Form /BBox [0 0 36 36] /Resources << >> /Length ${appearance.length} >>\nstream\n${appearance}endstream`,
        },
      );
    }
    chunks.push({
      id: pageId,
      body:
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.widthPt} ${page.heightPt}] ` +
        `/CropBox [0 0 ${page.widthPt} ${page.heightPt}] /Contents ${contentId} 0 R ` +
        annotations +
        `/Resources << /ProcSet [/PDF] >> >>`,
    });
  }
  chunks.push({
    id: 1,
    body: '<< /Type /Catalog /Pages 2 0 R >>',
  });
  chunks.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`,
  });
  chunks.sort((a, b) => a.id - b.id);

  const parts: Uint8Array[] = [encoder.encode('%PDF-1.4\n')];
  let offset = parts[0]!.length;
  const offsets = new Map<number, number>();
  for (const chunk of chunks) {
    const obj = encoder.encode(`${chunk.id} 0 obj\n${chunk.body}\nendobj\n`);
    offsets.set(chunk.id, offset);
    parts.push(obj);
    offset += obj.length;
  }
  const xrefStart = offset;
  const maxId = chunks[chunks.length - 1]!.id;
  let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id++) {
    const pos = offsets.get(id) ?? 0;
    xref += `${String(pos).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  parts.push(encoder.encode(xref));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}
