import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { __resetClipboardForTests } from '../../src/app/clipboardActions';
import { useUiStore } from '../../src/app/stores/ui';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { encodeOps } from '../../src/export/encodeOps';
import { importOpsBytes } from '../../src/export/importOps';
import { MoveTool } from '../../src/tools/move/MoveTool';
import { TextTool } from '../../src/tools/text/TextTool';
import { pointer } from './toolContext';

describe('workspace 图层组', () => {
  let s: ReturnType<typeof useWorkspaceStore>;

  beforeEach(() => {
    setActivePinia(createPinia());
    s = useWorkspaceStore();
    __resetClipboardForTests();
  });

  function groupedLayers(background: 'white' | 'transparent' = 'white') {
    s.createNewDocument({
      name: '分组测试',
      width: 32,
      height: 32,
      background,
      foregroundHex: '#000000',
    });
    s.createLayer();
    s.createLayer();
    const doc = s.activeDocument()!;
    const [base, lower, upper] = doc.layers;
    s.selectLayer(lower!.id, 'range');
    s.groupSelectedLayers();
    return { doc, base: base!, lower: lower!, upper: upper!, groupId: doc.groups[0]!.id };
  }

  it('组内拖排同步更新面板与像素栈，撤销和重做保持相同顺序', () => {
    const { doc, base, lower, upper, groupId } = groupedLayers();
    s.selectLayer(lower.id);
    s.dropSelectedLayers(1);
    expect(doc.layers.map((layer) => layer.id)).toEqual([base.id, upper.id, lower.id]);
    expect(s.activeSummary!.groups[0]!.memberIds).toEqual([upper.id, lower.id]);
    const revision = doc.history.revision;
    s.moveLayer(0, 1);
    s.moveLayer(1, 0);
    expect(doc.history.revision).toBe(revision);
    s.selectGroup(groupId);
    s.sendLayerToBack(lower.id);
    expect(doc.layers.map((layer) => layer.id)).toEqual([upper.id, lower.id, base.id]);
    s.undo();
    s.undo();
    expect(s.activeSummary!.groups[0]!.memberIds).toEqual([lower.id, upper.id]);
    s.redo();
    expect(s.activeSummary!.groups[0]!.memberIds).toEqual([upper.id, lower.id]);
  });

  it('组内粘贴、拷贝选区和新建文字可撤销，工程可重新打开', async () => {
    const { doc, base, lower, upper, groupId } = groupedLayers();
    s.selectLayer(base.id);
    s.copy();
    s.selectLayer(lower.id);
    await s.paste();
    const pasted = doc.activeLayerId;
    expect(doc.groups[0]!.memberIds).toEqual([lower.id, pasted, upper.id]);
    expect((await importOpsBytes(await encodeOps(doc))).groups[0]!.memberIds).toEqual([
      lower.id,
      pasted,
      upper.id,
    ]);
    s.undo();
    expect(doc.groups[0]!.memberIds).toEqual([lower.id, upper.id]);
    s.redo();
    expect(doc.groups[0]!.memberIds).toEqual([lower.id, pasted, upper.id]);
    s.selectAll();
    s.duplicateActiveLayer();
    expect(doc.groups[0]!.memberIds).toEqual([lower.id, pasted, doc.activeLayerId, upper.id]);
    s.undo();
    s.deselect();
    s.selectLayer(lower.id);
    const tool = new TextTool();
    const ctx = s.makeToolContext()!;
    tool.pointerDown(pointer(5, 20), ctx);
    tool.setContent('组内文字', ctx);
    expect(tool.commit(ctx)).toBe(true);
    expect(doc.groups[0]!.memberIds).toEqual([lower.id, doc.activeLayerId, pasted, upper.id]);
    s.undo();
    s.selectGroup(groupId);
    await s.paste();
    expect(doc.layers.at(-1)?.id).toBe(doc.activeLayerId);
    expect(doc.groups[0]!.memberIds).toEqual([lower.id, pasted, upper.id]);
    expect(s.activeSummary!.focusedGroupId).toBeNull();
  });

  it('合并可见确认隐藏组，撤销恢复所有图层和组', () => {
    const { doc, base, groupId } = groupedLayers();
    s.toggleGroupVisibility(groupId);
    s.selectLayer(base.id);
    s.groupSelectedLayers();
    const originalGroups = doc.groups.map((group) => group.clone());
    const ui = useUiStore();
    s.mergeVisible();
    expect(ui.confirm?.message).toContain('隐藏');
    expect(doc.layers).toHaveLength(3);
    ui.cancelConfirm();
    expect(doc.groups).toEqual(originalGroups);
    s.mergeVisible();
    ui.acceptConfirm();
    expect(doc.layers.map((layer) => layer.id)).toEqual([base.id]);
    expect(doc.groups).toEqual([]);
    s.undo();
    expect(doc.layers).toHaveLength(3);
    expect(doc.groups).toEqual(originalGroups);
  });

  it('有像素选区时整组移动不会修改当前成员，清除选区后整组一起移动', () => {
    const { doc, lower, upper } = groupedLayers();
    s.selectAll();
    const ctx = s.makeToolContext()!;
    const tool = new MoveTool();
    const key = new KeyboardEvent('keydown', { code: 'ArrowRight' });
    const revision = doc.history.revision;
    tool.keyDown(key, ctx);
    expect(doc.history.revision).toBe(revision);
    s.deselect();
    tool.keyDown(key, ctx);
    expect([lower.x, upper.x]).toEqual([1, 1]);
    s.undo();
    expect([lower.x, upper.x]).toEqual([0, 0]);
  });
});
