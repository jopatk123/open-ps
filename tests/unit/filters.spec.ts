// @vitest-environment node
import { createPinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { Viewport } from '../../src/canvas/Viewport';
import { createDocument } from '../../src/document/createDocument';
import { Selection } from '../../src/document/Selection';
import { fillSurface, readPixels, writePixels, type PixelBlock } from '../../src/document/surface';
import { FilterSession } from '../../src/app/filterSession';
import { useUiStore } from '../../src/app/stores/ui';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { mixFilterPatch } from '../../src/filters/apply';
import { handleFilterRequest } from '../../src/filters/dispatch';
import { boxesForGauss, gaussianBlur } from '../../src/filters/gaussianBlur';
import { blurPadding, clampGaussianRadius } from '../../src/filters/params';
import { unsharpMask } from '../../src/filters/unsharpMask';

function rgba(w: number, h: number, fill: [number, number, number, number]): PixelBlock['data'] {
  const data = new Uint8ClampedArray(w * h * 4) as PixelBlock['data'];
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return data;
}

function px(
  data: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const i = (y * w + x) * 4;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
}

function setPx(
  data: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  c: [number, number, number, number],
): void {
  const i = (y * w + x) * 4;
  data[i] = c[0];
  data[i + 1] = c[1];
  data[i + 2] = c[2];
  data[i + 3] = c[3];
}

function impulseDocument() {
  const doc = createDocument({
    name: 't',
    width: 6,
    height: 6,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const layer = doc.activeLayer!;
  fillSurface(layer.surface, { r: 0, g: 0, b: 0, a: 255 });
  writePixels(layer.surface, { data: rgba(1, 1, [255, 255, 255, 255]), width: 1, height: 1 }, 2, 2);
  return { doc, layer };
}

describe('高斯模糊', () => {
  it('均匀不透明色保持不变', () => {
    const src = rgba(5, 5, [40, 80, 120, 255]);
    for (const radius of [0.5, 1, 4]) {
      const out = gaussianBlur(src, 5, 5, radius);
      for (let i = 0; i < out.length; i++) expect(out[i]).toBeCloseTo(src[i] ?? 0, 0);
    }
  });

  it('透明像素保持透明，半透明邻接不发黑', () => {
    const src = rgba(3, 1, [0, 0, 0, 0]);
    setPx(src, 3, 0, 0, [255, 0, 0, 255]);
    const out = gaussianBlur(src, 3, 1, 1);
    const edge = px(out, 3, 1, 0);
    expect(edge[3]).toBeGreaterThan(0);
    expect(edge[3]).toBeLessThan(255);
    expect(edge[0]).toBeGreaterThan(edge[1]!);
    expect(edge[0]).toBeGreaterThan(edge[2]!);
  });

  it('半径 < 2 与盒式近似都能把脉冲铺开', () => {
    const src = rgba(7, 7, [0, 0, 0, 255]);
    setPx(src, 7, 3, 3, [255, 255, 255, 255]);
    const small = gaussianBlur(src, 7, 7, 1);
    const large = gaussianBlur(src, 7, 7, 2.5);
    expect(px(small, 7, 3, 3)[0]).toBeLessThan(255);
    expect(px(small, 7, 4, 3)[0]).toBeGreaterThan(0);
    expect(px(large, 7, 3, 3)[0]).toBeLessThan(px(small, 7, 3, 3)[0]!);
    expect(px(large, 7, 5, 3)[0]).toBeGreaterThan(0);
  });

  it('三次盒式窗口为正奇数', () => {
    for (const size of boxesForGauss(8)) {
      expect(size % 2).toBe(1);
      expect(size).toBeGreaterThanOrEqual(1);
    }
    expect(clampGaussianRadius(0)).toBe(0.1);
    expect(clampGaussianRadius(999)).toBe(250);
    expect(blurPadding(1)).toBeGreaterThanOrEqual(1);
  });

  it('Worker 协议与纯函数结果一致（允许 ±1）', () => {
    const data = rgba(4, 2, [10, 20, 30, 255]);
    setPx(data, 4, 1, 0, [200, 0, 0, 255]);
    const expected = gaussianBlur(data, 4, 2, 1);
    const response = handleFilterRequest({
      type: 'gaussianBlur',
      jobId: 3,
      width: 4,
      height: 2,
      pixels: data.buffer.slice(0) as ArrayBuffer,
      radius: 1,
    });
    expect(response.type).toBe('done');
    if (response.type !== 'done' || !response.pixels) throw new Error('expected pixels');
    const got = new Uint8ClampedArray(response.pixels);
    expect(got.length).toBe(expected.length);
    for (let i = 0; i < got.length; i++)
      expect(Math.abs((got[i] ?? 0) - (expected[i] ?? 0))).toBeLessThanOrEqual(1);
  });
});

describe('锐化 USM', () => {
  it('平坦颜色不变，脉冲中心更亮', () => {
    const flat = rgba(5, 5, [80, 80, 80, 255]);
    const sharpenedFlat = unsharpMask(flat, 5, 5, 100, 1);
    for (let i = 0; i < flat.length; i++) expect(sharpenedFlat[i]).toBeCloseTo(flat[i] ?? 0, 0);

    const src = rgba(7, 7, [0, 0, 0, 255]);
    setPx(src, 7, 3, 3, [180, 180, 180, 255]);
    const out = unsharpMask(src, 7, 7, 200, 1);
    expect(px(out, 7, 3, 3)[0]).toBeGreaterThan(px(src, 7, 3, 3)[0]!);
  });

  it('Worker 协议复用模糊结果', () => {
    const data = rgba(3, 3, [40, 40, 40, 255]);
    setPx(data, 3, 1, 1, [200, 200, 200, 255]);
    const expected = unsharpMask(data, 3, 3, 80, 0.8);
    const response = handleFilterRequest({
      type: 'unsharpMask',
      jobId: 9,
      width: 3,
      height: 3,
      pixels: data.buffer.slice(0) as ArrayBuffer,
      amount: 80,
      radius: 0.8,
    });
    expect(response.type).toBe('done');
    if (response.type !== 'done' || !response.pixels) throw new Error('expected pixels');
    const got = new Uint8ClampedArray(response.pixels);
    for (let i = 0; i < got.length; i++)
      expect(Math.abs((got[i] ?? 0) - (expected[i] ?? 0))).toBeLessThanOrEqual(1);
  });
});

describe('选区混合与一步撤销', () => {
  it('未选中像素保持原值', () => {
    const original = { data: rgba(2, 1, [255, 0, 0, 255]), width: 2, height: 1 };
    const filtered = { data: rgba(2, 1, [0, 255, 0, 255]), width: 2, height: 1 };
    const selection = Selection.fromRect(4, 4, { x: 0, y: 0, width: 1, height: 1 });
    const mixed = mixFilterPatch(
      original,
      filtered,
      { x: 0, y: 0, width: 2, height: 1 },
      { x: 0, y: 0, width: 2, height: 1 },
      selection,
    );
    expect(mixed).not.toBeNull();
    expect([...mixed!.data]).toEqual([0, 255, 0, 255, 255, 0, 0, 255]);
  });

  it('会话提交后可撤销，选区外不变', async () => {
    const { doc, layer } = impulseDocument();
    doc.setSelection(Selection.fromRect(6, 6, { x: 0, y: 0, width: 3, height: 6 }));
    const outsideBefore = [...readPixels(layer.surface, { x: 4, y: 2, width: 1, height: 1 }).data];
    const session = new FilterSession(doc, layer);
    const ok = await session.commit({ kind: 'gaussianBlur', radius: 1 }, '高斯模糊');
    expect(ok).toBe(true);
    expect(doc.history.canUndo).toBe(true);
    const center = px(readPixels(layer.surface, { x: 0, y: 0, width: 6, height: 6 }).data, 6, 2, 2);
    expect(center[0]).toBeLessThan(255);
    expect([...readPixels(layer.surface, { x: 4, y: 2, width: 1, height: 1 }).data]).toEqual(
      outsideBefore,
    );
    doc.undo();
    const restored = readPixels(layer.surface, { x: 2, y: 2, width: 1, height: 1 }).data;
    expect([...restored]).toEqual([255, 255, 255, 255]);
  });

  it('预览覆盖缩放后部分可见的像素，并可恢复原图', async () => {
    const { doc, layer } = impulseDocument();
    const viewport = new Viewport(doc.view, doc.width, doc.height);
    viewport.setHostSize(4, 4, 1);
    Object.assign(doc.view, { zoom: 2, panX: -1, panY: -1 });
    const session = new FilterSession(doc, layer);
    const bounds = { x: 0, y: 0, width: 6, height: 6 };
    const before = readPixels(layer.surface, bounds).data;
    const filtered = gaussianBlur(before, 6, 6, 1);

    await session.preview({ kind: 'gaussianBlur', radius: 1 }, viewport);
    const after = readPixels(layer.surface, bounds).data;
    expect(px(after, 6, 2, 2)).toEqual(px(filtered, 6, 2, 2));
    expect(px(after, 6, 3, 2)).toEqual(px(before, 6, 3, 2));
    expect(doc.history.canUndo).toBe(false);
    session.dispose();
    expect(readPixels(layer.surface, bounds).data).toEqual(before);
  });

  it('关闭预览后丢弃尚未写入的预览结果', async () => {
    const { doc, layer } = impulseDocument();
    const workspace = useWorkspaceStore(createPinia());
    workspace.attachDocument(doc);
    expect(workspace.beginFilter()).toBe(true);
    const bounds = { x: 0, y: 0, width: 6, height: 6 };
    const before = readPixels(layer.surface, bounds).data;
    const params = { kind: 'gaussianBlur', radius: 1 } as const;

    await workspace.previewFilter(params);
    expect(readPixels(layer.surface, bounds).data).not.toEqual(before);
    const pending = workspace.previewFilter({ ...params, radius: 2 });
    workspace.restoreFilterPreview();
    await pending;
    expect(readPixels(layer.surface, bounds).data).toEqual(before);
    expect(await workspace.commitFilter(params)).toBe(true);
    expect(doc.history.canUndo).toBe(true);
  });

  it('已取消的提交不会清除新开启的滤镜会话', async () => {
    const { doc } = impulseDocument();
    const workspace = useWorkspaceStore(createPinia());
    workspace.attachDocument(doc);
    expect(workspace.beginFilter()).toBe(true);
    const pending = workspace.commitFilter({ kind: 'gaussianBlur', radius: 1 });
    expect(workspace.beginFilter()).toBe(true);
    const next = workspace.filterSession;

    expect(await pending).toBe(false);
    expect(workspace.filterSession).toBe(next);
    expect(doc.history.canUndo).toBe(false);
    workspace.cancelFilter();
  });

  it('锁定滤镜目标时恢复已有预览，并丢弃待写回结果', async () => {
    const { doc, layer } = impulseDocument();
    const workspace = useWorkspaceStore(createPinia());
    workspace.attachDocument(doc);
    const bounds = { x: 0, y: 0, width: 6, height: 6 };
    const before = readPixels(layer.surface, bounds).data;
    const params = { kind: 'gaussianBlur', radius: 1 } as const;
    expect(workspace.beginFilter()).toBe(true);
    await workspace.previewFilter(params);
    expect(readPixels(layer.surface, bounds).data).not.toEqual(before);

    const pending = workspace.previewFilter({ ...params, radius: 2 });
    workspace.toggleLayerLock(layer.id);
    expect(workspace.filterSession).toBeNull();
    expect(readPixels(layer.surface, bounds).data).toEqual(before);
    await pending;
    expect(readPixels(layer.surface, bounds).data).toEqual(before);
    expect(doc.history.undoCount).toBe(1);
    expect(workspace.beginFilter()).toBe(false);
  });

  it('文字图层的滤镜预览可取消，应用后一步撤销恢复文字和像素', async () => {
    const { doc, layer } = impulseDocument();
    layer.text = {
      content: '字',
      fontFamily: 'sans-serif',
      fontSizePx: 12,
      color: { r: 0, g: 0, b: 0, a: 255 },
      align: 'left',
    };
    const pinia = createPinia();
    const workspace = useWorkspaceStore(pinia);
    const ui = useUiStore(pinia);
    workspace.attachDocument(doc);
    const bounds = { x: 0, y: 0, width: 6, height: 6 };
    const before = readPixels(layer.surface, bounds).data;
    const params = { kind: 'gaussianBlur', radius: 1 } as const;

    workspace.openFilter('gaussianBlur');
    ui.acceptConfirm();
    expect(ui.dialog).toBe('gaussianBlur');
    expect(workspace.beginFilter()).toBe(true);
    await workspace.previewFilter(params);
    workspace.cancelFilter();
    expect(layer.text?.content).toBe('字');
    expect(doc.history.canUndo).toBe(false);
    expect(readPixels(layer.surface, bounds).data).toEqual(before);

    expect(workspace.beginFilter()).toBe(true);
    expect(await workspace.commitFilter(params)).toBe(true);
    expect(layer.isText).toBe(false);
    expect(readPixels(layer.surface, bounds).data).not.toEqual(before);
    doc.undo();
    expect(layer.text?.content).toBe('字');
    expect(doc.history.canUndo).toBe(false);
    expect(readPixels(layer.surface, bounds).data).toEqual(before);
  });

  it('图层与选区没有交集时完成提交且不创建历史记录', async () => {
    const { doc, layer } = impulseDocument();
    layer.x = 3;
    doc.setSelection(Selection.fromRect(6, 6, { x: 0, y: 0, width: 3, height: 6 }));
    const session = new FilterSession(doc, layer);
    const ok = await session.commit({ kind: 'gaussianBlur', radius: 1 }, '高斯模糊');
    expect(ok).toBe(true);
    expect(doc.history.canUndo).toBe(false);
  });
});
