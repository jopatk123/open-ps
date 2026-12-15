import { it, expect } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { Selection } from '../../src/document/Selection';
import { createAdjustment, previewAdjustment, setAdjustment } from '../../src/app/adjustments';
it('创建调整层把羽化选区转为蒙版，撤销一次恢复原选区', () => {
  setActivePinia(createPinia());
  const store = useWorkspaceStore();
  store.createNewDocument({
    name: '蒙版',
    width: 2,
    height: 1,
    background: 'white',
    foregroundHex: '#000000',
  });
  const doc = store.activeDocument()!;
  const selection = Selection.fromMask(2, 1, new Uint8Array([64, 255]));
  doc.setSelection(selection);
  createAdjustment(store, 'curves');
  expect(doc.selection).toBeNull();
  expect(doc.activeLayer?.mask).toEqual(selection.mask);
  doc.undo();
  expect(doc.selection).toBe(selection);
  expect(doc.layers).toHaveLength(1);
  doc.redo();
  expect(doc.activeLayer?.adjustment?.kind).toBe('curves');
});

it('拖动只更新预览，提交后一步撤销，副本的参数独立', () => {
  setActivePinia(createPinia());
  const store = useWorkspaceStore();
  store.createNewDocument({
    name: '预览',
    width: 8,
    height: 8,
    background: 'white',
    foregroundHex: '#000000',
  });
  const doc = store.activeDocument()!;
  createAdjustment(store, 'brightnessContrast');
  const layer = doc.activeLayer!;
  const revision = doc.history.revision;
  const a = { kind: 'brightnessContrast' as const, brightness: -80, contrast: 10 };
  previewAdjustment(store, a);
  previewAdjustment(store, { ...a, brightness: -10 });
  expect(doc.history.revision).toBe(revision);
  expect(layer.adjustment).toMatchObject({ brightness: 0 });
  setAdjustment(store, a);
  expect(store.activeView()?.adjustmentPreview).toBeNull();
  expect(layer.adjustment).toMatchObject({ brightness: -80 });
  doc.undo();
  expect(layer.adjustment).toMatchObject({ brightness: 0 });
  doc.redo();
  store.duplicateActiveLayer();
  setAdjustment(store, { ...a, brightness: 5 });
  expect(layer.adjustment).toMatchObject({ brightness: -80 });
  expect(doc.activeLayer?.adjustment).toMatchObject({ brightness: 5 });
});
