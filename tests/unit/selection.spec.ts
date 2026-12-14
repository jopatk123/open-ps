// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { selectionOutline } from '../../src/canvas/overlays/marchingAnts';
import { createDocument } from '../../src/document/createDocument';
import { SetSelectionCommand } from '../../src/document/history/commands/SetSelectionCommand';
import { Selection } from '../../src/document/Selection';
import { clearPaint, createPixelEdit, fillColorPaint } from '../../src/document/ops/pixelEdit';
import { isSoftwareCanvas } from '../../src/document/surface';
import { featherSelection } from '../../src/filters/feather';
import { morphSelection } from '../../src/filters/morphology';
import { RGBA_WHITE } from '../../src/lib/color';

function rectSel(w: number, h: number, x: number, y: number, rw: number, rh: number) {
  return Selection.fromRect(w, h, { x, y, width: rw, height: rh });
}

describe('Selection', () => {
  it('fromRect 裁剪到文档并支持负宽高', () => {
    const a = Selection.fromRect(8, 6, { x: 10, y: 10, width: 4, height: 4 });
    expect(a.isEmpty()).toBe(true);
    const b = Selection.fromRect(8, 6, { x: 5, y: 4, width: -3, height: -2 });
    expect(b.bounds).toEqual({ x: 2, y: 2, width: 3, height: 2 });
    expect(b.contains(2, 2)).toBe(true);
    expect(b.contains(4, 3)).toBe(true);
    expect(b.contains(5, 3)).toBe(false);
    expect(rectSel(8, 6, 2.5, 2, 0, 3).isEmpty()).toBe(true);
  });

  it('矩形的蚂蚁线是连续闭合环，反选后外框与内孔为两环', () => {
    const sel = rectSel(20, 12, 1, 1, 10, 6);
    const outer = [1, 1, 11, 1, 11, 7, 1, 7];
    expect(selectionOutline(sel).map((ring) => [...ring])).toEqual([outer]);
    expect(selectionOutline(Selection.fromMask(20, 12, sel.mask)).map((ring) => [...ring])).toEqual(
      [outer],
    );
    expect(selectionOutline(sel.invert()).map((ring) => [...ring])).toEqual([
      [0, 0, 20, 0, 20, 12, 0, 12],
      [1, 1, 1, 7, 11, 7, 11, 1],
    ]);
  });

  it('多边形选区蚂蚁线沿阶梯轮廓连成一环，而不是逐像素断开', () => {
    const sel = Selection.fromPolygon(10, 10, [
      { x: 1, y: 1 },
      { x: 8, y: 1 },
      { x: 1, y: 8 },
    ]);
    const rings = selectionOutline(sel);
    expect(rings).toHaveLength(1);
    const ring = rings[0]!;
    expect(ring.length).toBeGreaterThanOrEqual(8);
    expect(ring.length % 2).toBe(0);
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const x0 = ring[i * 2]!;
      const y0 = ring[i * 2 + 1]!;
      const x1 = ring[((i + 1) % n) * 2]!;
      const y1 = ring[((i + 1) % n) * 2 + 1]!;
      const axis = x0 === x1 || y0 === y1;
      expect(axis).toBe(true);
      expect(Math.abs(x1 - x0) + Math.abs(y1 - y0)).toBeGreaterThan(0);
    }
  });

  it('combine 四种模式与反选、平移', () => {
    const a = rectSel(8, 6, 0, 0, 4, 4);
    const b = rectSel(8, 6, 2, 2, 4, 4);
    const add = a.combine(b, 'add');
    expect(add.contains(0, 0)).toBe(true);
    expect(add.contains(5, 5)).toBe(true);
    expect(add.contains(1, 5)).toBe(false);
    const sub = a.combine(b, 'subtract');
    expect(sub.contains(0, 0)).toBe(true);
    expect(sub.contains(3, 3)).toBe(false);
    const inter = a.combine(b, 'intersect');
    expect(inter.bounds).toEqual({ x: 2, y: 2, width: 2, height: 2 });
    const inv = a.invert();
    expect(inv.contains(0, 0)).toBe(false);
    expect(inv.contains(7, 5)).toBe(true);
    const moved = a.translate(2, 1);
    expect(moved.contains(0, 0)).toBe(false);
    expect(moved.contains(2, 1)).toBe(true);
    expect(moved.contains(5, 4)).toBe(true);
  });

  it('fromEllipse 内部实心、外部为空、边缘抗锯齿', () => {
    const sel = Selection.fromEllipse(20, 20, { x: 2, y: 2, width: 16, height: 16 });
    expect(sel.contains(10, 10)).toBe(true);
    expect(sel.valueAt(10, 10)).toBe(255);
    expect(sel.contains(0, 0)).toBe(false);
    expect(sel.contains(2, 2)).toBe(false);
    let antiAliased = 0;
    for (const v of sel.mask) {
      if (v > 0 && v < 255) antiAliased++;
    }
    expect(antiAliased).toBeGreaterThan(0);
    expect(sel.isRectangular).toBe(false);
  });

  it('灰度 combine / invert 与羽化软边', () => {
    const mask = new Uint8Array(4);
    mask[0] = 200;
    mask[1] = 80;
    const a = Selection.fromMask(2, 2, mask);
    const b = Selection.fromMask(2, 2, Uint8Array.from([100, 100, 0, 0]));
    expect(a.combine(b, 'add').valueAt(0, 0)).toBe(255);
    expect(a.combine(b, 'subtract').valueAt(0, 0)).toBe(100);
    expect(a.combine(b, 'intersect').valueAt(0, 0)).toBe(78);
    expect(a.invert().valueAt(0, 0)).toBe(55);
    expect(a.isRectangular).toBe(false);
    const hard = rectSel(32, 32, 8, 8, 16, 16);
    const soft = featherSelection(hard, 2);
    expect(soft.valueAt(16, 16)).toBe(255);
    expect(soft.valueAt(7, 16)).toBeGreaterThan(0);
    expect(soft.valueAt(7, 16)).toBeLessThan(255);
    expect(soft.hasVisibleOutline()).toBe(true);
    const tiny = featherSelection(rectSel(20, 20, 9, 9, 1, 1), 8);
    expect(tiny.isEmpty()).toBe(false);
    expect(tiny.hasVisibleOutline()).toBe(false);
    expect(selectionOutline(tiny)).toEqual([]);
  });

  it('选区命令可撤销且不标记未导出修改', () => {
    const doc = createDocument({
      name: 't',
      width: 8,
      height: 6,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const sel = rectSel(8, 6, 1, 1, 3, 3);
    doc.execute(new SetSelectionCommand({ before: null, after: sel, label: '选择' }));
    expect(doc.selection?.bounds).toEqual(sel.bounds);
    expect(doc.dirty).toBe(false);
    expect(doc.history.canUndo).toBe(true);
    doc.undo();
    expect(doc.selection).toBeNull();
    doc.redo();
    expect(doc.selection?.equals(sel)).toBe(true);
  });

  it('最大半径羽化保留单像素选区的最低非零权重', () => {
    const selection = featherSelection(rectSel(16, 16, 7, 7, 1, 1), 250);
    expect(selection.valueAt(7, 7)).toBe(1);
    expect(selection.hasVisibleOutline()).toBe(false);
  });
});

describe('形态学与像素修补', () => {
  it('没有 50% 轮廓的软选区执行扩展或缩小时保留原蒙版', () => {
    const selection = Selection.fromMask(2, 1, Uint8Array.of(127, 64));
    expect(morphSelection(selection, 'expand', 100)).toBe(selection);
    expect(morphSelection(selection, 'contract', 1)).toBe(selection);
  });

  it('扩展与缩小选区', () => {
    const sel = rectSel(10, 10, 3, 3, 2, 2);
    const expanded = morphSelection(sel, 'expand', 1);
    expect(expanded.contains(2, 3)).toBe(true);
    expect(expanded.contains(4, 2)).toBe(true);
    expect(expanded.contains(1, 3)).toBe(false);
    const contracted = morphSelection(expanded, 'contract', 1);
    expect(contracted.contains(3, 3)).toBe(true);
    expect(contracted.contains(2, 3)).toBe(false);
  });

  it('从画布边缘缩小覆盖整张图的选区', () => {
    const full = rectSel(6, 5, 0, 0, 6, 5);
    expect(morphSelection(full, 'contract', 1).bounds).toEqual({ x: 1, y: 1, width: 4, height: 3 });
    expect(morphSelection(full, 'contract', 3).isEmpty()).toBe(true);
  });

  it('清除与填充选区像素可撤销', () => {
    const doc = createDocument({
      name: 't',
      width: 4,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const sel = rectSel(4, 4, 0, 0, 2, 2);
    doc.setSelection(sel);
    const clear = createPixelEdit(doc, { selection: sel, label: '清除', paint: clearPaint });
    expect(clear).not.toBeNull();
    doc.execute(clear!);
    expect(doc.dirty).toBe(true);
    const surface = doc.layers[0]!.surface;
    expect(isSoftwareCanvas(surface)).toBe(true);
    if (isSoftwareCanvas(surface)) {
      expect(surface.data[3]).toBe(0);
      expect(surface.data[(2 * 4 + 2) * 4 + 3]).toBe(255);
    }
    const fill = createPixelEdit(doc, {
      selection: sel,
      label: '填充',
      paint: fillColorPaint({ r: 10, g: 20, b: 30, a: 255 }),
    });
    doc.execute(fill!);
    if (isSoftwareCanvas(surface)) {
      expect([...surface.data.slice(0, 4)]).toEqual([10, 20, 30, 255]);
    }
    doc.undo();
    doc.undo();
    if (isSoftwareCanvas(surface)) {
      expect([...surface.data.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    }
  });

  it('半选中像素按权重清除', () => {
    const doc = createDocument({
      name: 't',
      width: 2,
      height: 1,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const mask = new Uint8Array(2);
    mask[0] = 128;
    mask[1] = 0;
    const sel = Selection.fromMask(2, 1, mask);
    const clear = createPixelEdit(doc, { selection: sel, label: '清除', paint: clearPaint });
    doc.execute(clear!);
    const surface = doc.layers[0]!.surface;
    expect(isSoftwareCanvas(surface)).toBe(true);
    if (isSoftwareCanvas(surface)) {
      expect(surface.data[3]).toBe(127);
      expect(surface.data[7]).toBe(255);
    }
  });
});

it('局部合并与裁切平移保留灰度面积和精确边界', () => {
  const mask = new Uint8Array(100);
  mask.set([64, 128, 255], 54);
  const a = Selection.fromMask(10, 10, mask);
  const b = rectSel(10, 10, 5, 5, 3, 1);
  for (const s of [
    a.combine(b, 'add'),
    a.combine(b, 'intersect'),
    a.combine(b, 'subtract'),
    a.translate(4, 0),
    a.translate(-5, -5),
    a.translate(1, 1),
  ]) {
    expect(s).toEqual(Selection.fromMask(10, 10, s.mask));
  }
  expect(a.translate(-5, -5).selectedPixels).toBeCloseTo(1 + 128 / 255);
  expect(a.combine(b, 'subtract').selectedPixels).toBeCloseTo(64 / 255);
  expect(a.combine(b, 'intersect').bounds).toEqual({ x: 5, y: 5, width: 2, height: 1 });
});
