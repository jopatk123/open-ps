// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { selectionOutline } from '../../src/canvas/overlays/marchingAnts';
import { createDocument } from '../../src/document/createDocument';
import { SetSelectionCommand } from '../../src/document/history/commands/SetSelectionCommand';
import { Selection } from '../../src/document/Selection';
import { clearPaint, createPixelEdit, fillColorPaint } from '../../src/document/ops/pixelEdit';
import { isSoftwareCanvas } from '../../src/document/surface';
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

  it('矩形的蚂蚁线每条边连续，反选后仍保留内部边界', () => {
    const sel = rectSel(20, 12, 1, 1, 10, 6);
    const edges = [1, 1, 11, 1, 1, 7, 11, 7, 1, 1, 1, 7, 11, 1, 11, 7];
    expect([...selectionOutline(sel)]).toEqual(edges);
    expect([...selectionOutline(Selection.fromMask(20, 12, sel.mask))]).toEqual(edges);
    expect([...selectionOutline(sel.invert())]).toEqual([
      0, 0, 20, 0, 1, 1, 11, 1, 1, 7, 11, 7, 0, 12, 20, 12, 0, 0, 0, 12, 1, 1, 1, 7, 11, 1, 11, 7,
      20, 0, 20, 12,
    ]);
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
});

describe('形态学与像素修补', () => {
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
});
