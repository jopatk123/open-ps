import { useShellStore } from '../../src/app/stores/shell';
import { pointer } from './toolContext';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetLayerThumbsForTests } from '../../src/app/layerThumbs';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { Selection } from '../../src/document/Selection';
import { isEditingMask } from '../../src/document/maskSession';
import { Layer } from '../../src/document/Layer';

describe('工作区图层蒙版', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetLayerThumbsForTests();
  });

  it('路径直接生成蒙版，不修改已有选区，撤销后路径仍可编辑', () => {
    const s = useWorkspaceStore();
    s.createNewDocument({
      name: '',
      width: 128,
      height: 128,
      background: 'white',
      foregroundHex: '#000000',
    });
    const doc = s.activeDocument()!;
    const original = Selection.fromRect(doc.width, doc.height, { x: 1, y: 1, width: 5, height: 5 });
    doc.selection = original;
    useShellStore().setTool('pen');
    s.syncTool();
    const tool = s.toolManager.penTool()!;
    const ctx = s.makeToolContext()!;
    for (const e of [pointer(20, 20), pointer(100, 20), pointer(20, 100)]) {
      tool.pointerDown(e, ctx);
      tool.pointerUp(e, ctx);
    }
    const path = doc.workPath;
    s.createMaskFromPath();
    expect(doc.selection).toBe(original);
    expect(doc.activeLayer?.mask?.[doc.width * 30 + 30]).toBe(255);
    expect(doc.activeLayer?.mask?.[doc.width * 2 + 2]).toBe(0);
    s.undo();
    expect(doc.activeLayer?.mask).toBeUndefined();
    expect(doc.workPath).toBe(path);
    tool.resume(ctx);
    expect(s.penCanSelect).toBe(true);
  });

  it('从选区创建蒙版、反相、切换编辑目标并可撤销', () => {
    const s = useWorkspaceStore();
    s.createNewDocument({
      name: '',
      width: 8,
      height: 8,
      background: 'white',
      foregroundHex: '#000000',
    });
    const doc = s.activeDocument()!;
    const layer = doc.layers[0]!;
    expect(s.activeSummary?.canCreateMask).toBe(false);
    doc.setSelection(Selection.fromRect(8, 8, { x: 1, y: 1, width: 3, height: 3 }));
    s.replaceSummary(doc.id);
    expect(s.activeSummary?.canCreateMask).toBe(true);
    s.createMaskFromSelection();
    expect(layer.mask?.[1 * 8 + 1]).toBe(255);
    expect(layer.mask?.[0]).toBe(0);
    expect(isEditingMask(doc)).toBe(true);
    expect(s.activeSummary?.canCreateMask).toBe(false);
    expect(s.activeSummary?.canInvertMask).toBe(true);
    s.invertActiveMask();
    expect(layer.mask?.[1 * 8 + 1]).toBe(0);
    s.undo();
    expect(layer.mask?.[1 * 8 + 1]).toBe(255);
    s.selectLayer(layer.id);
    expect(isEditingMask(doc)).toBe(false);
    s.focusLayerMask(layer.id);
    expect(isEditingMask(doc)).toBe(true);
  });

  it('仅允许对与选区实际重叠的单个图层创建蒙版', () => {
    const s = useWorkspaceStore();
    s.createNewDocument({
      name: '',
      width: 5,
      height: 1,
      background: 'white',
      foregroundHex: '#000000',
    });
    const doc = s.activeDocument()!;
    const base = doc.activeLayer!;
    const layer = new Layer({ name: '图层', x: 2, width: 1, height: 1 });
    doc.insertLayer(layer, 1);
    s.selectLayer(layer.id);
    doc.setSelection(Selection.fromMask(5, 1, new Uint8Array([255, 0, 0, 0, 255])));
    s.replaceSummary(doc.id);
    expect(s.activeSummary?.canCreateMask).toBe(false);
    s.createMaskFromSelection();
    expect(layer.mask).toBeUndefined();

    doc.setSelection(Selection.fromRect(5, 1, { x: 2, y: 0, width: 1, height: 1 }));
    s.selectLayer(base.id, 'toggle');
    expect(s.activeSummary?.canCreateMask).toBe(false);
    s.createMaskFromSelection();
    expect(base.mask).toBeUndefined();
    expect(layer.mask).toBeUndefined();

    s.selectLayer(layer.id);
    s.createMaskFromSelection();
    expect(layer.mask).toEqual(new Uint8Array([255]));
    expect(isEditingMask(doc)).toBe(true);
    s.duplicateLayer(layer.id);
    expect(doc.activeLayer?.mask).toEqual(layer.mask);
    expect(s.activeSummary?.editingMaskLayerId).toBeNull();
  });
});
