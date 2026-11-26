import { describe, expect, it } from 'vitest';
import {
  insertSelectedAtDisplayIndex,
  moveSelectedToEdge,
  nearestLayerId,
  rangeLayerIds,
  sameLayerOrder,
} from '../../src/document/ops/layerOrder';

describe('图层顺序', () => {
  const stack = ['bg', 'l1', 'l2'];

  it('按显示插入点移动选中图层并保留相对顺序', () => {
    expect(insertSelectedAtDisplayIndex(stack, ['l1'], 0)).toEqual(['bg', 'l2', 'l1']);
    expect(insertSelectedAtDisplayIndex(stack, ['l1', 'l2'], 3)).toEqual(['l1', 'l2', 'bg']);
    expect(insertSelectedAtDisplayIndex(stack, ['bg', 'l2'], 1)).toEqual(['l1', 'bg', 'l2']);
  });

  it('置顶置底保留选中图层的堆叠间距顺序', () => {
    expect(moveSelectedToEdge(stack, ['bg', 'l2'], 'front')).toEqual(['l1', 'bg', 'l2']);
    expect(moveSelectedToEdge(stack, ['l1', 'l2'], 'back')).toEqual(['l1', 'l2', 'bg']);
  });

  it('从锚点连选闭区间', () => {
    expect(rangeLayerIds(stack, 'bg', 'l2')).toEqual(['bg', 'l1', 'l2']);
    expect(rangeLayerIds(stack, 'l2', 'l1')).toEqual(['l1', 'l2']);
  });

  it('就近挑剩余图层', () => {
    expect(nearestLayerId(stack, ['bg', 'l2'], 'l1')).toBe('bg');
    expect(sameLayerOrder(stack, [...stack])).toBe(true);
  });
});
