// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { runFloodFill } from '../../src/filters/client';
import { FillTool } from '../../src/tools/fill/FillTool';
import { MagicWandTool } from '../../src/tools/magicWand/MagicWandTool';
import { ToolManager } from '../../src/tools/ToolManager';
import { pointer, toolContext } from './toolContext';

vi.mock('../../src/filters/client');

function fullMask() {
  return { mask: new Uint8Array(4).fill(255), bounds: { x: 0, y: 0, width: 2, height: 2 } };
}
function pendingMask() {
  let resolve!: (mask: ReturnType<typeof fullMask>) => void;
  const promise = new Promise<ReturnType<typeof fullMask>>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe.each([
  { name: '填充', FloodTool: FillTool },
  { name: '魔棒', FloodTool: MagicWandTool },
])('$name 异步任务', ({ FloodTool }) => {
  function setup() {
    const doc = createDocument({
      name: 't',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const tool = new FloodTool();
    const ctx = toolContext(doc);
    return { doc, tool, ctx };
  }

  beforeEach(() => vi.resetAllMocks());

  it('锁定图层时，魔棒仍可读取像素建立选区，填充不发起计算', async () => {
    const pending = pendingMask();
    vi.mocked(runFloodFill).mockReturnValue(pending.promise);
    const { doc, tool, ctx } = setup();
    doc.activeLayer!.locked = true;
    tool.pointerDown(pointer(0, 0), ctx);
    if (tool instanceof MagicWandTool) tool.pointerUp(pointer(0, 0), ctx);
    expect(tool.busy()).toBe(tool.id === 'magicWand');
    pending.resolve(fullMask());
    await pending.promise;
    expect(tool.busy()).toBe(false);
    expect(doc.selection?.contains(0, 0) ?? false).toBe(tool.id === 'magicWand');
    expect(doc.history.undoCount).toBe(tool.id === 'magicWand' ? 1 : 0);
  });

  it.each([
    [
      '目标图层像素变更',
      ({ doc }: ReturnType<typeof setup>) => {
        doc.notifyPixels(doc.activeLayer!.id, { x: 0, y: 0, width: 1, height: 1 });
      },
    ],
    [
      '选区变更',
      ({ ctx }: ReturnType<typeof setup>) => {
        ctx.commitSelection(
          Selection.fromRect(2, 2, { x: 1, y: 1, width: 1, height: 1 }),
          'replace',
        );
      },
    ],
  ])('%s后丢弃旧结果', async (_, change) => {
    const pending = pendingMask();
    vi.mocked(runFloodFill).mockReturnValue(pending.promise);
    const { doc, tool, ctx } = setup();
    tool.pointerDown(pointer(0, 0), ctx);
    if (tool instanceof MagicWandTool) tool.pointerUp(pointer(0, 0), ctx);
    expect(tool.busy()).toBe(true);

    change({ doc, tool, ctx });
    const revision = doc.history.revision;
    expect(vi.mocked(runFloodFill).mock.calls[0]?.[1].aborted).toBe(true);
    pending.resolve(fullMask());
    await pending.promise;
    expect(doc.history.revision).toBe(revision);
    expect(tool.busy()).toBe(false);
  });

  it('切换工具后取消 Worker，并允许重新发起任务', async () => {
    const pending = pendingMask();
    vi.mocked(runFloodFill).mockReturnValueOnce(pending.promise);
    vi.mocked(runFloodFill).mockReturnValueOnce(fullMask());
    const { doc, tool, ctx } = setup();
    tool.pointerDown(pointer(0, 0), ctx);
    if (tool instanceof MagicWandTool) tool.pointerUp(pointer(0, 0), ctx);
    tool.deactivate();
    expect(vi.mocked(runFloodFill).mock.calls[0]?.[1].aborted).toBe(true);
    pending.resolve(fullMask());
    await pending.promise;
    expect(doc.history.canUndo).toBe(false);

    tool.pointerDown(pointer(0, 0), ctx);
    if (tool instanceof MagicWandTool) tool.pointerUp(pointer(0, 0), ctx);
    expect(doc.history.undoCount).toBe(1);
  });

  it('Worker 失败时提示并释放工具', async () => {
    const failure = new Error('Worker 启动失败');
    const pending = Promise.reject(failure);
    vi.mocked(runFloodFill).mockReturnValue(pending);
    const { doc, tool, ctx } = setup();
    const reportError = vi.spyOn(ctx, 'reportFloodFillError');
    tool.pointerDown(pointer(0, 0), ctx);
    if (tool instanceof MagicWandTool) tool.pointerUp(pointer(0, 0), ctx);
    await expect(pending).rejects.toBe(failure);
    expect(reportError).toHaveBeenCalledOnce();
    expect(tool.busy()).toBe(false);
    expect(doc.history.canUndo).toBe(false);
  });

  it('指针中断放弃未确认的魔棒，已点击的填充继续执行', async () => {
    const pending = pendingMask();
    vi.mocked(runFloodFill).mockReturnValue(pending.promise);
    const { ctx } = setup();
    const manager = new ToolManager();
    const wand = new FloodTool().id === 'magicWand';
    manager.setActive(new FloodTool().id, ctx);
    expect(manager.pointerDown(1, pointer(0, 0), ctx)).toBe(true);
    manager.pointerCancel(1, ctx);
    expect(vi.mocked(runFloodFill).mock.calls[0]?.[1].aborted).toBe(wand);
    pending.resolve(fullMask());
    await pending.promise;
    expect(ctx.doc.history.undoCount).toBe(wand ? 0 : 1);
  });

  it('等待 Worker 时仍可用空格拖动画布', async () => {
    const pending = pendingMask();
    vi.mocked(runFloodFill).mockReturnValue(pending.promise);
    const { tool, ctx } = setup();
    const manager = new ToolManager();
    manager.setActive(tool.id, ctx);
    const panBy = vi.spyOn(ctx, 'panBy');
    manager.pointerDown(1, pointer(0, 0), ctx);
    manager.pointerUp(1, pointer(0, 0), ctx);

    ctx.spaceDown = true;
    expect(manager.pointerDown(1, pointer(0, 0), ctx)).toBe(true);
    manager.pointerMove(1, pointer(3, 4), ctx);
    manager.pointerUp(1, pointer(3, 4), ctx);
    expect(panBy).toHaveBeenCalledWith(3, 4);

    pending.resolve(fullMask());
    await pending.promise;
    expect(ctx.doc.history.undoCount).toBe(1);
  });
});

it('魔棒跳过中间容差，松手后只提交最终结果', async () => {
  vi.resetAllMocks();
  const pending = pendingMask();
  vi.mocked(runFloodFill).mockReturnValueOnce(pending.promise).mockReturnValueOnce(fullMask());
  const doc = createDocument({
    name: 't',
    width: 2,
    height: 2,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const ctx = toolContext(doc),
    tool = new MagicWandTool();
  tool.pointerDown(pointer(0, 0), ctx);
  tool.pointerMove(pointer(10, 0));
  tool.pointerUp(pointer(20, 0), ctx);
  expect(doc.history.undoCount).toBe(0);
  pending.resolve(fullMask());
  await pending.promise;
  expect(vi.mocked(runFloodFill).mock.calls.map(([o]) => o.tolerance)).toEqual([32, 52]);
  expect(doc.history.undoCount).toBe(1);
});

it('再次点击魔棒可替换未完成任务，迟到的结果不改变新选区', async () => {
  vi.resetAllMocks();
  const pending = pendingMask();
  const latest = {
    mask: new Uint8Array([0, 0, 0, 255]),
    bounds: { x: 1, y: 1, width: 1, height: 1 },
  };
  vi.mocked(runFloodFill).mockReturnValueOnce(pending.promise).mockReturnValueOnce(latest);
  const doc = createDocument({
    name: 't',
    width: 2,
    height: 2,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const ctx = toolContext(doc),
    manager = new ToolManager();
  manager.setActive('magicWand', ctx);
  for (const x of [0, 1]) {
    expect(manager.pointerDown(1, pointer(x, x), ctx)).toBe(true);
    manager.pointerUp(1, pointer(x, x), ctx);
  }
  expect(vi.mocked(runFloodFill).mock.calls[0]?.[1].aborted).toBe(true);
  pending.resolve(fullMask());
  await pending.promise;
  expect(doc.selection?.bounds).toEqual(latest.bounds);
  expect(doc.history.undoCount).toBe(1);
});
