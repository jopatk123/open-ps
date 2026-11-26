import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { layerMenuItems } from '../../src/app/layerMenu';
import { resetLayerThumbsForTests } from '../../src/app/layerThumbs';
import { useWorkspaceStore } from '../../src/app/stores/workspace';

function seed(s: ReturnType<typeof useWorkspaceStore>) {
  s.createNewDocument({
    name: '',
    width: 32,
    height: 32,
    background: 'white',
    foregroundHex: '#000000',
  });
}

describe('图层面板菜单可用性', () => {
  let s: ReturnType<typeof useWorkspaceStore>;

  beforeEach(() => {
    setActivePinia(createPinia());
    s = useWorkspaceStore();
    resetLayerThumbsForTests();
  });

  function disabled(layerId: string) {
    return Object.fromEntries(
      layerMenuItems(s.activeDocument(), layerId).map((item) => [item.id, item.disabled]),
    );
  }

  it('单层时删除、置顶、置底和向下合并禁用', () => {
    seed(s);
    const id = s.activeDocument()!.activeLayerId;
    expect(disabled(id)).toMatchObject({
      rename: false,
      duplicate: false,
      duplicateTo: false,
      bringToFront: true,
      sendToBack: true,
      mergeDown: true,
      delete: true,
    });
  });

  it('中间可见层可置顶置底和向下合并，隐藏后不可向下合并', () => {
    seed(s);
    s.createLayer();
    s.createLayer();
    const doc = s.activeDocument()!;
    const mid = doc.layers[1]!;
    expect(disabled(mid.id)).toMatchObject({
      bringToFront: false,
      sendToBack: false,
      mergeDown: false,
      delete: false,
    });
    s.toggleVisibility(mid.id);
    expect(disabled(mid.id).mergeDown).toBe(true);
  });

  it('无文档时全部禁用', () => {
    expect(layerMenuItems(undefined, undefined).every((item) => item.disabled)).toBe(true);
  });
});
