// @vitest-environment node
import { expect, it } from 'vitest';
import { Layer } from '../../src/document/Layer';
import { Document } from '../../src/document/Document';
import { compositeLayers } from '../../src/document/ops/compositeLayers';
import { createSurface, readPixels, surfaceByteSize } from '../../src/document/surface';
import { encodeOps } from '../../src/export/encodeOps';
import { importOpsBytes } from '../../src/export/importOps';
import { unpackZip } from '../../src/export/zip';
import { mergeDownCommand, mergeVisibleCommand } from '../../src/document/ops/merge';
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

it('调整层位于最底部时，扩展颜色填入最低像素层，空蒙版跟随画布', async () => {
  const { canvasSizeCommand } = await import('../../src/document/ops/canvasSize');
  const { adj, base } = fixture();
  adj.mask = undefined;
  const doc = new Document({ ...size, name: '扩展', layers: [adj, base] });
  doc.execute(
    canvasSizeCommand(doc, {
      width: 4,
      height: 1,
      anchorX: 1,
      anchorY: 0,
      extend: 'foreground',
      relative: false,
      foreground: { r: 0, g: 0, b: 0, a: 255 },
      label: '扩展',
    })!,
  );
  expect(adj.surface.width).toBe(4);
  expect(surfaceByteSize(adj.surface)).toBe(0);
  expect(render(doc.layers)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  doc.undo();
  expect(adj.surface.width).toBe(2);
});

it('查找表合并遵循原顺序，遇到半透明层分开计算', () => {
  const { fg, adj } = fixture();
  adj.mask = undefined;
  adj.adjustment = { kind: 'invert' };
  const light = adj.clone('亮度');
  light.adjustment = { kind: 'brightnessContrast', brightness: 75, contrast: 0 };
  expect(render([fg, adj, light]).slice(0, 4)).toEqual([128, 255, 255, 128]);
  light.opacity = 0.5;
  expect(render([fg, adj, light, adj]).slice(0, 4)).toEqual([191, 0, 0, 128]);
});

it('小图层以外的背景受到全局调整时拒绝向下合并', () => {
  const { base, adj } = fixture();
  const small = new Layer({
    width: 1,
    height: 1,
    name: '小图',
    fill: { r: 50, g: 0, b: 0, a: 255 },
  });
  adj.adjustment = { kind: 'invert' };
  adj.mask = undefined;
  const doc = new Document({
    ...size,
    name: '合并',
    layers: [base, small, adj],
    activeLayerId: adj.id,
  });
  expect(mergeDownCommand(doc, '合并')).toBeNull();
  adj.adjustment.clipped = true;
  expect(mergeDownCommand(doc, '合并')).not.toBeNull();
});
