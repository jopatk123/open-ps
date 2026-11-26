import { createPinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { useShellStore } from '../../src/app/stores/shell';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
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
import { pointer } from './toolContext';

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

describe('工作区图层锁定', () => {
  it('拖排和置底按参与图层判断锁定，允许未锁定图层跨过锁定层', () => {
    const s = useWorkspaceStore(createPinia());
    s.attachDocument(doc());
    s.createLayer();
    s.createLayer();
    s.createLayer();
    const document = s.activeDocument()!;
    const order = () => document.layers.map((layer) => layer.id);
    const initial = order();
    const [bg, low, locked, top] = [initial[0]!, initial[1]!, initial[2]!, initial[3]!];
    s.toggleLayerLock(locked);
    const revision = document.history.revision;

    s.selectLayer(bg);
    s.selectLayer(locked, 'toggle');
    s.dropSelectedLayers(1);
    expect(order()).toEqual(initial);
    expect(document.history.revision).toBe(revision);

    s.selectLayer(low);
    s.selectLayer(top, 'toggle');
    s.dropSelectedLayers(4);
    expect(order()).toEqual([low, top, bg, locked]);
    s.undo();
    expect(order()).toEqual(initial);
    s.sendLayerToBack(top);
    expect(order()).toEqual([low, top, bg, locked]);
  });

  it('给正在编辑的文字图层上锁会关闭编辑器并清除画布预览', () => {
    const s = useWorkspaceStore(createPinia());
    s.attachDocument(doc());
    useShellStore().setTool('text');
    s.syncTool();
    const tool = s.toolManager.textTool()!;
    tool.pointerDown(pointer(8, 6), s.makeToolContext()!);
    s.updateTextDraft('原文');
    s.commitToolSession();
    const layer = s.activeDocument()!.activeLayer!;
    tool.pointerDown(pointer(layer.x + 4, layer.y + 4), s.makeToolContext()!);
    s.updateTextDraft('改过');
    expect(s.textEditor?.content).toBe('改过');
    expect(s.activeView()?.livePaint?.type).toBe('hideLayer');

    s.toggleLayerLock(layer.id);
    expect(s.textEditor).toBeNull();
    expect(s.activeView()?.livePaint).toBeNull();
    expect(layer.text?.content).toBe('原文');
    expect(s.activeSummary?.undoLabel).toBe('锁定图层');
  });
});
