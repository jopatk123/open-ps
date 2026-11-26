import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetLayerThumbsForTests } from '../../src/app/layerThumbs';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { Selection } from '../../src/document/Selection';
import { isEditingMask } from '../../src/document/maskSession';

describe('工作区图层蒙版', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetLayerThumbsForTests();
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
});
