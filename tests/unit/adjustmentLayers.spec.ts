// @vitest-environment node
import { expect, it } from 'vitest';
import { Layer } from '../../src/document/Layer';
import { Document } from '../../src/document/Document';
import { compositeLayers } from '../../src/document/ops/compositeLayers';
import { createSurface, readPixels, surfaceByteSize } from '../../src/document/surface';
import { encodeOps } from '../../src/export/encodeOps';
import { importOpsBytes } from '../../src/export/importOps';
import { unpackZip } from '../../src/export/zip';
import { mergeVisibleCommand } from '../../src/document/ops/merge';
const size = { width: 2, height: 1 };
const rect = { ...size, x: 0, y: 0 };
function fixture() {
  const base = new Layer({ ...size, name: '白', fill: { r: 255, g: 255, b: 255, a: 255 } });
  const fg = new Layer({ ...size, name: '红', fill: { r: 255, g: 0, b: 0, a: 128 } });
  const adj = new Layer({
    ...size,
    name: '反相',
    adjustment: { kind: 'invert', clipped: true },
    mask: new Uint8Array([255, 0]),
  });
  return { base, fg, adj, doc: new Document({ ...size, name: '调整', layers: [base, fg, adj] }) };
}
function render(layers: Layer[]) {
  const s = createSurface(2, 1);
  compositeLayers(layers, s, rect);
  return [...readPixels(s, rect).data];
}
it('剪贴在半透明基底上，隐藏基底不会改变背景', () => {
  const { base, fg, adj } = fixture();
  expect(render([base, fg, adj])).toEqual([127, 255, 255, 255, 255, 127, 127, 255]);
  fg.visible = false;
  expect(render([base, fg, adj])).toEqual(render([base]));
});
it('叠加、蒙版和不透明度不改变原始 alpha', () => {
  const { fg, adj } = fixture();
  adj.adjustment = { kind: 'invert' };
  adj.opacity = 0.5;
  expect(render([fg, adj])).toEqual([128, 128, 128, 128, 255, 0, 0, 128]);
  adj.opacity = 1;
  expect(render([fg, adj, adj.clone('副本')])).toEqual(render([fg]));
  expect(surfaceByteSize(adj.surface)).toBe(0);
});
it('工程仅保存调整参数和蒙版，合并和撤销保持画面', async () => {
  const { doc, adj } = fixture();
  const bytes = await encodeOps(doc);
  expect((await unpackZip(bytes)).some((e) => e.name === 'layers/' + adj.id + '.png')).toBe(false);
  const next = await importOpsBytes(bytes);
  expect(next.layers[2]?.adjustment).toEqual(adj.adjustment);
  const before = render(doc.layers);
  expect(render(next.layers)).toEqual(before);
  next.execute(mergeVisibleCommand(next, '合并')!);
  expect(render(next.layers)).toEqual(before);
  next.undo();
  expect(render(next.layers)).toEqual(before);
});
