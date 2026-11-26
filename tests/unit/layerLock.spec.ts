import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import {
  canDeleteLayerIds,
  canEditLayerPixels,
  canReorderLayerIds,
  idsHaveLocked,
  layerLocked,
} from '../../src/document/ops/layerLock';
import { canMergeDown, canMergeVisible, mergeDownCommand } from '../../src/document/ops/merge';

function doc() {
  return createDocument({
    name: 't',
    width: 4,
    height: 4,
    baseLayerName: '背景',
    nextLayerNumber: 2,
    fill: { r: 255, g: 255, b: 255, a: 255 },
  });
}

describe('图层锁定策略', () => {
  it('缺省未锁定，旧工程字段视为未锁定', () => {
    expect(layerLocked(undefined)).toBe(false);
    expect(layerLocked({})).toBe(false);
    expect(layerLocked({ locked: false })).toBe(false);
    expect(layerLocked({ locked: true })).toBe(true);
    expect(canEditLayerPixels(new Layer({ name: 'a', width: 1, height: 1 }))).toBe(true);
  });

  it('锁定层不能删除或重排，未锁定层仍可绕过它排序', () => {
    const layers = [
      { id: 'a', locked: true },
      { id: 'b', locked: false },
      { id: 'c', locked: false },
    ];
    expect(idsHaveLocked(layers, ['a', 'b'])).toBe(true);
    expect(canReorderLayerIds(layers, ['a'])).toBe(false);
    expect(canReorderLayerIds(layers, ['b', 'c'])).toBe(true);
    expect(canDeleteLayerIds(layers, ['a'])).toBe(false);
    expect(canDeleteLayerIds(layers, ['b'])).toBe(true);
    expect(canDeleteLayerIds(layers, ['a', 'b', 'c'])).toBe(false);
    expect(canDeleteLayerIds(layers, ['b', 'c'])).toBe(true);
  });

  it('任一参与层锁定时拒绝向下合并和合并可见图层', () => {
    const d = doc();
    const top = new Layer({ name: '图层 1', width: 4, height: 4 });
    d.layers.push(top);
    d.selectLayer(top.id);
    expect(canMergeDown(d)).toBe(true);
    top.locked = true;
    expect(canMergeDown(d)).toBe(false);
    expect(mergeDownCommand(d, '向下合并')).toBeNull();
    top.locked = false;
    d.layers[0]!.locked = true;
    expect(canMergeDown(d)).toBe(false);
    expect(canMergeVisible(d)).toBe(false);
    d.layers[0]!.locked = false;
    expect(canMergeVisible(d)).toBe(true);
  });
});
