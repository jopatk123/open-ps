// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Document } from '../../src/document/Document';
import type { Command } from '../../src/document/history/Command';
import { CompositeCommand } from '../../src/document/history/Command';
import { DEFAULT_HISTORY_BUDGET, History } from '../../src/document/history/History';
import { SetSelectionCommand } from '../../src/document/history/commands/SetSelectionCommand';
import { Layer } from '../../src/document/Layer';
import { Selection } from '../../src/document/Selection';

class StubCommand implements Command {
  readonly log: string[];
  constructor(
    readonly label: string,
    readonly byteSize: number,
    log: string[] = [],
  ) {
    this.log = log;
  }
  apply(): void {
    this.log.push(`apply:${this.label}`);
  }
  revert(): void {
    this.log.push(`revert:${this.label}`);
  }
}

function emptyDoc(budgetBytes: number): Document {
  const layer = new Layer({ name: '背景', width: 2, height: 2 });
  return new Document({
    name: 't',
    width: 2,
    height: 2,
    layers: [layer],
    budgetBytes,
  });
}

describe('History', () => {
  it('默认预算与 PRODUCT §8.4 一致', () => {
    expect(DEFAULT_HISTORY_BUDGET).toBe(512 * 1024 * 1024);
  });

  it('execute 入栈，undo/redo 成对调用 apply/revert，新命令清空 redo', () => {
    const log: string[] = [];
    const doc = emptyDoc(1024);
    const a = new StubCommand('A', 10, log);
    const b = new StubCommand('B', 10, log);
    const c = new StubCommand('C', 10, log);

    doc.execute(a);
    doc.execute(b);
    expect(doc.history.canUndo).toBe(true);
    expect(doc.history.undoLabel).toBe('B');
    expect(doc.dirty).toBe(true);

    doc.undo();
    expect(doc.history.redoLabel).toBe('B');
    doc.undo();
    expect(doc.dirty).toBe(false);
    expect(doc.history.canUndo).toBe(false);

    doc.redo();
    doc.execute(c);
    expect(doc.history.canRedo).toBe(false);
    expect(doc.history.undoLabel).toBe('C');
    expect(log).toEqual(['apply:A', 'apply:B', 'revert:B', 'revert:A', 'apply:A', 'apply:C']);
  });

  it('markUnsaved 把载入的内容标为未保存', () => {
    const doc = emptyDoc(1024);
    expect(doc.dirty).toBe(false);
    doc.markUnsaved();
    expect(doc.dirty).toBe(true);
    doc.markClean(doc.history.contentRevision);
    expect(doc.dirty).toBe(false);
  });

  it('commit 只入栈不 apply', () => {
    const log: string[] = [];
    const h = new History({ budgetBytes: 100 });
    const cmd = new StubCommand('画笔', 8, log);
    h.commit(cmd);
    expect(log).toEqual([]);
    expect(h.canUndo).toBe(true);
    h.undo(emptyDoc(100));
    expect(log).toEqual(['revert:画笔']);
  });

  it('撤销后创建新分支时，同深度的新状态仍有未保存修改', () => {
    const doc = emptyDoc(1024);
    doc.execute(new StubCommand('已保存', 10));
    doc.history.markClean();
    doc.undo();
    doc.redo();
    expect(doc.dirty).toBe(false);

    doc.undo();
    doc.execute(new StubCommand('替代修改', 10));
    expect(doc.dirty).toBe(true);
    expect(doc.history.canRedo).toBe(false);
  });

  it('超出预算时从最旧处淘汰，不影响当前步骤', () => {
    const h = new History({ budgetBytes: 100 });
    const doc = emptyDoc(100);
    h.execute(doc, new StubCommand('1', 40));
    h.execute(doc, new StubCommand('2', 40));
    h.execute(doc, new StubCommand('3', 40));
    expect(h.undoCount).toBe(2);
    expect(h.usedBytes).toBe(80);
    expect(h.undoLabel).toBe('3');
    h.undo(doc);
    expect(h.undoLabel).toBe('2');
    h.undo(doc);
    expect(h.canUndo).toBe(false);
  });

  it('淘汰内容修改后，保留内容版本及导出状态，选区撤销和重做均不改变它', () => {
    const doc = emptyDoc(70);
    doc.execute(new StubCommand('内容修改', 10));
    const savedRevision = doc.history.contentRevision;
    const selection = Selection.fromRect(2, 2, { x: 0, y: 0, width: 1, height: 1 });
    doc.execute(new SetSelectionCommand({ before: null, after: selection, label: '选择' }));
    expect(doc.history.usedBytes).toBe(68);
    expect(doc.history.undoCount).toBe(1);
    expect(doc.history.contentRevision).toBe(savedRevision);
    expect(doc.dirty).toBe(true);

    doc.markClean(savedRevision);
    doc.undo();
    expect(doc.history.contentRevision).toBe(savedRevision);
    expect(doc.dirty).toBe(false);
    doc.redo();
    expect(doc.history.contentRevision).toBe(savedRevision);
    expect(doc.dirty).toBe(false);
  });

  it('单步超过预算时，仍可识别并保存已应用的内容修改', () => {
    const doc = emptyDoc(10);
    doc.execute(new StubCommand('大图像素修改', 11));
    expect(doc.history.canUndo).toBe(false);
    expect(doc.dirty).toBe(true);
    doc.history.markClean();
    expect(doc.dirty).toBe(false);
  });

  it('嵌套命令的像素脏区未知时重绘整图，同时发出选区事件', () => {
    const doc = emptyDoc(1024);
    const layerId = doc.activeLayerId;
    const selection = Selection.fromRect(2, 2, { x: 0, y: 0, width: 1, height: 1 });
    const knownDirty = {
      label: '局部像素',
      byteSize: 1,
      apply() {},
      revert() {},
      affects: 'pixels' as const,
      pixelDirty: { layerId, rect: selection.bounds },
    };
    const unknownDirty = { ...knownDirty, pixelDirty: undefined };
    const events: string[] = [];
    doc.events.on('pixels', () => events.push('pixels'));
    doc.events.on('structure', () => events.push('structure'));
    doc.events.on('selection', () => events.push('selection'));
    const mixed = new CompositeCommand('像素和选区', [
      knownDirty,
      new SetSelectionCommand({ before: null, after: selection, label: '选择' }),
    ]);
    doc.execute(new CompositeCommand('复合', [mixed, unknownDirty]));
    expect(events).toEqual(['structure', 'selection']);
    doc.undo();
    expect(events).toEqual(['structure', 'selection', 'structure', 'selection']);
  });

  it('CompositeCommand 正序 apply、逆序 revert', () => {
    const log: string[] = [];
    const doc = emptyDoc(1024);
    doc.execute(
      new CompositeCommand('复合', [new StubCommand('X', 1, log), new StubCommand('Y', 1, log)]),
    );
    doc.undo();
    expect(log).toEqual(['apply:X', 'apply:Y', 'revert:Y', 'revert:X']);
  });
});
