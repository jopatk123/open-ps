import { loadLayerAlpha } from '../../src/app/selectionActions';
import { soloVisibility } from '../../src/app/layerVisibility';
import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiStore } from '../../src/app/stores/ui';
import { useShellStore } from '../../src/app/stores/shell';
import { __resetClipboardForTests } from '../../src/app/clipboardActions';
import { layerThumbVersion, resetLayerThumbsForTests } from '../../src/app/layerThumbs';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { Selection } from '../../src/document/Selection';
import { readPixels, writePixels } from '../../src/document/surface';
import * as filterClient from '../../src/filters/client';
import { TextTool } from '../../src/tools/text/TextTool';
import { pointer } from './toolContext';
import { encodeDocument } from '../../src/export/encode';
import {
  documentFromImageData,
  ImportImageError,
  importImageFile,
} from '../../src/export/importImage';
import type { PdfSession } from '../../src/export/importPdf';
import { loadPdfEngine } from '../../src/export/loadPdfEngine';

vi.mock('../../src/export/importImage', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, importImageFile: vi.fn() };
});
vi.mock('../../src/export/loadPdfEngine', () => ({
  loadPdfEngine: vi.fn(),
}));
vi.mock('../../src/export/encode', () => ({ encodeDocument: vi.fn() }));

const names = (s: ReturnType<typeof useWorkspaceStore>) =>
  s.activeSummary!.layers.map((l) => l.name);

function seed(
  s: ReturnType<typeof useWorkspaceStore>,
  background: 'white' | 'transparent' = 'white',
) {
  s.createNewDocument({
    name: '',
    width: 1920,
    height: 1080,
    background,
    foregroundHex: '#000000',
  });
}

describe('workspace store', () => {
  let s: ReturnType<typeof useWorkspaceStore>;

  beforeEach(() => {
    setActivePinia(createPinia());
    s = useWorkspaceStore();
    vi.mocked(importImageFile).mockReset();
    vi.mocked(loadPdfEngine).mockReset();
    __resetClipboardForTests();
    resetLayerThumbsForTests();
  });

  it('启动时没有文档，新建后标题格式与 CS5 一致', () => {
    expect(s.summaries).toHaveLength(0);
    seed(s);
    expect(s.activeSummary?.title).toBe('未命名-1 @ 100% (背景, RGB/8)');
    expect(names(s)).toEqual(['背景']);
    seed(s);
    expect(s.summaries.map((t) => t.name)).toEqual(['未命名-1', '未命名-2']);
  });

  it('连续启动即时调整时，旧任务的清理不取消新任务', async () => {
    seed(s);
    const doc = s.activeDocument()!;
    const original = filterClient.runColorAdjust;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const worker = vi.spyOn(filterClient, 'runColorAdjust').mockImplementation(async (...args) => {
      if (args[1].kind === 'invert') await pending;
      return original(...args);
    });
    try {
      s.applyColorAdjust('desaturate');
      s.applyColorAdjust('invert');
      await flushPromises();
      release();
      await flushPromises();
      expect(doc.history.undoLabel).toBe('反相');
    } finally {
      worker.mockRestore();
    }
  });

  it('即时调整等待结果时，后续填充不会被旧像素覆盖', async () => {
    seed(s);
    const doc = s.activeDocument()!;
    useShellStore().setForeground('#ff0000');

    s.applyColorAdjust('invert');
    s.fillForeground();

    await flushPromises();
    expect(s.filterSession).toBeNull();
    const readColor = () => [
      ...readPixels(doc.activeLayer!.surface, { x: 0, y: 0, width: 1, height: 1 }).data,
    ];
    expect(readColor()).toEqual([255, 0, 0, 255]);
    doc.undo();
    expect(readColor()).toEqual([255, 255, 255, 255]);
    expect(doc.history.canUndo).toBe(false);
  });

  it('透明背景底层命名为图层 1', () => {
    seed(s, 'transparent');
    expect(names(s)).toEqual(['图层 1']);
  });

  it('工具请求栅格化时会通知工作区的确认 action 订阅者', () => {
    seed(s);
    const actions: string[] = [];
    const unsubscribe = s.$onAction(({ name }) => actions.push(name));
    const proceed = vi.fn();
    expect(s.makeToolContext()!.ensureRasterized(proceed)).toBe(true);
    unsubscribe();

    expect(actions).toContain('confirmRasterization');
    expect(proceed).not.toHaveBeenCalled();
  });

  it('画布中断时提交当前选框', () => {
    seed(s);
    useShellStore().setTool('marquee');
    s.setHostSize(1920, 1080, 1);
    const viewport = s.activeView()!.viewport;
    const start = viewport.toScreen({ x: 100.25, y: 100.25 });
    const end = viewport.toScreen({ x: 149.75, y: 149.75 });
    const pointer = {
      screenX: start.x,
      screenY: start.y,
      pressure: 0.5,
      buttons: 1,
      shift: false,
      alt: false,
      ctrl: false,
    };
    expect(s.handleCanvasPointer('down', 1, pointer)).toBe(true);
    s.handleCanvasPointer('move', 1, { ...pointer, screenX: end.x, screenY: end.y });
    s.cancelCanvasPointer(1);
    expect(s.activeDocument()!.selection?.bounds).toEqual({
      x: 100,
      y: 100,
      width: 50,
      height: 50,
    });
  });

  it('切换文档会取消拖动，旧指针松开时不会提交到新文档', () => {
    seed(s);
    const first = s.activeDocument()!;
    seed(s);
    const second = s.activeDocument()!;
    useShellStore().setTool('marquee');
    s.setHostSize(1920, 1080, 1);
    s.activateTab(first.id);
    const pointer = {
      screenX: 100,
      screenY: 100,
      pressure: 0.5,
      buttons: 1,
      shift: false,
      alt: false,
      ctrl: false,
    };
    expect(s.handleCanvasPointer('down', 1, pointer)).toBe(true);
    s.handleCanvasPointer('move', 1, { ...pointer, screenX: 150, screenY: 150 });
    s.activateTab(second.id);
    s.handleCanvasPointer('up', 1, { ...pointer, screenX: 150, screenY: 150, buttons: 0 });
    expect(first.selection).toBeNull();
    expect(second.selection).toBeNull();

    const viewport = s.activeView()!.viewport;
    const start = viewport.toScreen({ x: 100.25, y: 100.25 });
    const end = viewport.toScreen({ x: 149.75, y: 149.75 });
    expect(
      s.handleCanvasPointer('down', 2, { ...pointer, screenX: start.x, screenY: start.y }),
    ).toBe(true);
    s.handleCanvasPointer('up', 2, { ...pointer, screenX: end.x, screenY: end.y, buttons: 0 });
    expect(second.selection?.bounds).toEqual({ x: 100, y: 100, width: 50, height: 50 });
  });

  it('关闭干净标签不确认；有修改时弹出确认', () => {
    seed(s);
    const id = s.activeDocumentId;
    s.requestCloseTab(id);
    expect(s.summaries).toHaveLength(0);

    seed(s);
    s.createLayer();
    const dirtyId = s.activeDocumentId;
    s.requestCloseTab(dirtyId);
    const ui = useUiStore();
    expect(ui.confirm?.message).toContain('未命名-2');
    expect(s.summaries).toHaveLength(1);
    ui.acceptConfirm();
    expect(s.summaries).toHaveLength(0);
  });

  it('关闭标签前提交尚未结束的位置调整', () => {
    seed(s);
    const doc = s.activeDocument()!;
    s.previewLayerOrigin('x', 15);
    expect(doc.dirty).toBe(false);

    s.requestCloseTab(doc.id);
    expect(useUiStore().confirm?.message).toContain(doc.name);
    expect(s.activeDocument()).toBe(doc);
    expect(s.originGesture).toBeNull();
    expect(doc.history.undoLabel).toBe('移动');
  });

  it('合并图层的确认只对发起操作的标签有效', () => {
    seed(s);
    s.createLayer();
    s.toggleVisibility(s.activeLayer!.id);
    const first = s.activeDocument()!;
    s.mergeVisible();
    const ui = useUiStore();
    expect(ui.confirm?.message).toContain('隐藏');

    seed(s);
    s.createLayer();
    const second = s.activeDocument()!;
    ui.acceptConfirm();
    expect(first.layers).toHaveLength(2);
    expect(second.layers).toHaveLength(2);
  });

  it('图层超出尺寸上限时提示，合并及调整尺寸均保持原状', () => {
    s.createNewDocument({
      name: '',
      width: 12,
      height: 10,
      background: 'white',
      foregroundHex: '#000000',
    });
    s.createLayer();
    const doc = s.activeDocument()!;
    doc.activeLayer!.x = 8192;
    const revision = doc.history.revision;
    s.mergeDown();
    const ui = useUiStore();
    expect(ui.toast?.message).toContain('8204 × 10');

    doc.layers[0]!.x = 8192;
    expect(
      s.applyCanvasSize({
        width: 13,
        height: 10,
        relative: false,
        anchorX: 0,
        anchorY: 0,
        extend: 'white',
        foregroundHex: '#000000',
      }),
    ).toBe(false);

    expect(
      s.applyCanvasSize({
        width: 1,
        height: 10,
        relative: false,
        anchorX: 0,
        anchorY: 0,
        extend: 'transparent',
        foregroundHex: '#000000',
      }),
    ).toBe(true);
    const resizedRevision = doc.history.revision;
    expect(s.applyImageSize({ width: 1024, height: 10, method: 'nearest' })).toBe(false);
    expect(ui.toast?.message).toContain('12288 × 10');
    expect(doc.layers).toHaveLength(2);
    expect(doc.width).toBe(1);
    expect(resizedRevision).toBe(revision + 1);
    expect(doc.history.revision).toBe(resizedRevision);
  });

  it('新建图层插在当前图层上方并递增编号，可撤销', () => {
    seed(s);
    s.createLayer();
    expect(names(s)).toEqual(['背景', '图层 1']);
    expect(s.activeLayer?.name).toBe('图层 1');
    expect(s.activeSummary?.undoLabel).toBe('新建图层');
    expect(s.activeSummary?.dirty).toBe(true);
    s.undo();
    expect(names(s)).toEqual(['背景']);
    expect(s.activeSummary?.dirty).toBe(false);
    s.redo();
    expect(names(s)).toEqual(['背景', '图层 1']);
  });

  it('独显可切换目标，恢复时保留组和成员的原显隐', () => {
    seed(s);
    const doc = s.activeDocument()!;
    const base = doc.activeLayerId;
    s.createLayer();
    const top = doc.activeLayerId;
    s.toggleVisibility(top);
    s.groupSelectedLayers();
    const group = doc.groups[0]!;
    s.toggleGroupVisibility(group.id);
    soloVisibility(s, base);
    soloVisibility(s, top);
    expect(doc.groupById(group.id)?.visible).toBe(true);
    expect(doc.layers.map((l) => l.visible)).toEqual([false, true]);
    soloVisibility(s, top);
    expect(doc.groupById(group.id)?.visible).toBe(false);
    expect(doc.layers.map((l) => l.visible)).toEqual([true, false]);
  });

  it('按图层自身透明度载入选区，裁掉画布外像素并保留半透明权重', () => {
    seed(s, 'transparent');
    const doc = s.activeDocument()!;
    const layer = doc.activeLayer!;
    layer.x = -1;
    layer.y = 1;
    writePixels(
      layer.surface,
      { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 93]) },
      0,
      0,
    );
    loadLayerAlpha(doc, layer);
    expect(doc.selection?.bounds).toEqual({ x: 0, y: 1, width: 1, height: 1 });
    expect(doc.selection?.mask[doc.width]).toBe(93);
    s.undo();
    expect(doc.selection).toBeNull();
  });

  it('批量调整逐层恢复原值，跨组复制保留归属并一步撤销', () => {
    seed(s);
    const d = s.activeDocument()!;
    const base = d.activeLayerId;
    s.createLayer();
    const top = d.activeLayerId;
    s.groupSelectedLayers();
    s.selectLayer(top);
    s.previewLayerOpacity(top, 60);
    s.commitLayerOpacity();
    s.selectLayer(base, 'toggle');
    s.previewLayerOpacity(base, 40);
    s.previewLayerOpacity(base, 30);
    s.commitLayerOpacity();
    expect(d.layers.map((l) => l.opacity)).toEqual([0.3, 0.3]);
    s.undo();
    expect(d.layers.map((l) => l.opacity)).toEqual([1, 0.6]);
    s.setLayerBlendMode(base, 'multiply');
    expect(d.layers.map((l) => l.blendMode)).toEqual(['multiply', 'multiply']);
    s.undo();
    expect(d.layers.map((l) => l.blendMode)).toEqual(['normal', 'normal']);
    s.duplicateLayer(top);
    expect(d.layers).toHaveLength(4);
    expect(d.groups[0]?.memberIds).toEqual([top, d.layers[3]!.id]);
    expect(s.activeSummary?.selectedLayerIds).toEqual([d.layers[1]!.id, d.layers[3]!.id]);
    s.undo();
    expect(d.layers.map((l) => l.id)).toEqual([base, top]);
    expect(d.groups[0]?.memberIds).toEqual([top]);
  });

  it('多选按文档隔离，批量显隐、删除和重排一步撤销', () => {
    seed(s);
    s.createLayer();
    s.createLayer();
    const first = s.activeDocument()!;
    const [bg, mid, top] = first.layers;
    s.selectLayer(top!.id);
    s.selectLayer(bg!.id, 'range');
    expect(s.activeSummary!.selectedLayerIds).toEqual([bg!.id, mid!.id, top!.id]);

    seed(s);
    expect(s.activeSummary!.selectedLayerIds).toEqual([s.activeDocument()!.activeLayerId]);
    s.activateTab(first.id);
    expect(s.activeSummary!.selectedLayerIds).toEqual([bg!.id, mid!.id, top!.id]);

    s.toggleVisibility(top!.id);
    expect(first.layers.every((layer) => !layer.visible)).toBe(true);
    expect(s.activeSummary!.undoLabel).toBe('图层可见性');
    s.undo();
    expect(first.layers.every((layer) => layer.visible)).toBe(true);

    s.selectLayer(top!.id);
    s.selectLayer(mid!.id, 'toggle');
    s.deleteLayer(top!.id);
    expect(names(s)).toEqual(['背景']);
    expect(s.activeLayer?.id).toBe(bg!.id);
    s.undo();
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2']);
    expect(s.activeLayer?.id).toBe(mid!.id);

    s.selectLayer(top!.id);
    s.selectLayer(mid!.id, 'toggle');
    s.dropSelectedLayers(3);
    expect(names(s)).toEqual(['图层 1', '图层 2', '背景']);
    s.undo();
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2']);

    s.sendLayerToBack(mid!.id);
    expect(names(s)).toEqual(['图层 1', '图层 2', '背景']);
    s.undo();
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2']);
  });

  it('删除全部选中图层时至少保留一层', () => {
    seed(s);
    s.createLayer();
    const doc = s.activeDocument()!;
    s.selectLayer(doc.layers[0]!.id, 'range');
    s.deleteLayer(doc.activeLayerId);
    expect(names(s)).toEqual(['背景']);
  });

  it('删除图层后选中下方图层；只剩一个时不能删除', () => {
    seed(s);
    s.createLayer();
    s.createLayer();
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2']);
    s.deleteLayer(s.activeLayer!.id);
    expect(names(s)).toEqual(['背景', '图层 1']);
    expect(s.activeLayer?.name).toBe('图层 1');
    s.deleteLayer(s.activeLayer!.id);
    s.deleteLayer(s.activeLayer!.id);
    expect(names(s)).toEqual(['背景']);
  });

  it('重排、显隐、重命名、不透明度、复制均可撤销', () => {
    seed(s);
    s.createLayer();
    s.moveLayer(1, 0);
    expect(names(s)).toEqual(['图层 1', '背景']);

    const l = s.activeLayer!;
    s.toggleVisibility(l.id);
    expect(s.activeLayer?.visible).toBe(false);

    s.renameLayer(l.id, '  天空  ');
    expect(s.activeLayer?.name).toBe('天空');
    s.renameLayer(l.id, '   ');
    expect(s.activeLayer?.name).toBe('天空');

    s.previewLayerOrigin('x', 12);
    s.previewLayerOrigin('y', -4);
    s.commitLayerOrigin();
    expect(s.activeLayer?.x).toBe(12);
    expect(s.activeLayer?.y).toBe(-4);
    s.undo();
    expect(s.activeLayer?.x).toBe(0);
    expect(s.activeLayer?.y).toBe(0);

    s.previewLayerOpacity(l.id, 140);
    s.commitLayerOpacity();
    expect(s.activeLayer?.opacity).toBe(100);

    s.previewLayerOpacity(l.id, 40);
    s.commitLayerOpacity();
    expect(s.activeLayer?.opacity).toBe(40);

    s.setLayerBlendMode(l.id, 'multiply');
    expect(s.activeLayer?.blendMode).toBe('multiply');
    s.setLayerBlendMode(l.id, 'multiply');

    s.duplicateLayer(l.id);
    expect(names(s)).toEqual(['天空', '天空 副本', '背景']);
    expect(s.activeLayer?.visible).toBe(false);
    expect(s.activeLayer?.blendMode).toBe('multiply');

    s.undo();
    expect(names(s)).toEqual(['天空', '背景']);
    s.undo();
    expect(s.activeLayer?.blendMode).toBe('normal');
    s.undo();
    expect(s.activeLayer?.opacity).toBe(100);
  });

  it('删除未选中的图层时保留当前图层', () => {
    seed(s);
    const background = s.activeLayer!.id;
    s.createLayer();
    s.createLayer();
    const top = s.activeLayer!.id;

    s.deleteLayer(background);
    expect(s.activeLayer?.id).toBe(top);
    s.undo();
    expect(s.activeLayer?.id).toBe(top);
    s.redo();
    expect(s.activeLayer?.id).toBe(top);
  });

  it('缩放档位与状态栏输入会更新标签标题', () => {
    seed(s);
    expect(s.activeSummary?.zoomLabel).toBe('100');
    s.zoomIn();
    expect(s.activeSummary?.zoomLabel).toBe('200');
    s.zoomOut();
    expect(s.activeSummary?.zoomLabel).toBe('100');
    expect(s.setZoomFromInput('66.67')).toBe(true);
    expect(s.activeSummary?.title).toContain('@ 66.67%');
    expect(s.setZoomFromInput('nope')).toBe(false);
  });

  it('关闭当前标签后，恢复的视口使用最新宿主尺寸和 DPR', () => {
    s.setHostSize(800, 600, 1);
    seed(s);
    const first = s.activeDocumentId;
    s.actualPixels();
    seed(s);
    s.setHostSize(500, 300, 2);
    s.closeDocument(s.activeDocumentId);

    expect(s.activeDocumentId).toBe(first);
    expect(s.activeView()?.viewport.bitmapWidth).toBe(1000);
    expect(s.activeView()?.viewport.bitmapHeight).toBe(600);
    expect(s.activeSummary?.zoomLabel).toBe('100');
  });

  it('平移和缩放复用图层摘要，不提高缩略图版本', () => {
    s.setHostSize(800, 600, 1);
    seed(s);
    const version = s.activeSummary!.layers[0]!.thumbVersion;
    s.panBy(20, 20);
    s.zoomIn();
    expect(s.activeSummary!.layers[0]!.thumbVersion).toBe(version);
    expect(s.activeSummary?.zoomLabel).toBe('50');
  });

  it('像素提交和撤销提高缩略图版本，关闭文档后清掉缓存', () => {
    seed(s, 'transparent');
    const docId = s.activeDocumentId as string;
    const layerId = s.activeSummary!.layers[0]!.id;
    const initial = s.activeSummary!.layers[0]!.thumbVersion;
    expect(initial).toBe(1);
    s.fillForeground();
    const afterFill = s.activeSummary!.layers[0]!.thumbVersion;
    expect(afterFill).toBeGreaterThan(initial);
    s.undo();
    expect(s.activeSummary!.layers[0]!.thumbVersion).toBeGreaterThan(afterFill);
    s.closeDocument(docId);
    expect(layerThumbVersion(docId, layerId)).toBe(0);
  });

  it('缩略图版本按文档隔离', () => {
    seed(s);
    s.fillForeground();
    const firstId = s.activeDocumentId;
    const firstVersion = s.activeSummary!.layers[0]!.thumbVersion;
    seed(s);
    expect(s.activeSummary!.layers[0]!.thumbVersion).toBe(1);
    s.activateTab(firstId);
    expect(s.activeSummary!.layers[0]!.thumbVersion).toBe(firstVersion);
  });

  it('置顶置底一步撤销，复制图层忽略像素选区', () => {
    seed(s);
    s.createLayer();
    s.createLayer();
    const doc = s.activeDocument()!;
    const bottom = doc.layers[0]!;
    s.bringLayerToFront(bottom.id);
    expect(doc.layers.at(-1)?.id).toBe(bottom.id);
    s.sendLayerToBack(bottom.id);
    expect(doc.layers[0]?.id).toBe(bottom.id);
    s.undo();
    expect(doc.layers.at(-1)?.id).toBe(bottom.id);

    doc.selection = Selection.fromRect(doc.width, doc.height, { x: 0, y: 0, width: 2, height: 2 });
    s.replaceSummary(doc.id);
    s.duplicateLayer(bottom.id);
    expect(doc.activeLayer?.surface.width).toBe(bottom.surface.width);
    expect(doc.activeLayer?.surface.height).toBe(bottom.surface.height);
  });

  it('横向修饰滚轮不会放大，行单位滚轮能平移', () => {
    s.setHostSize(800, 600, 1);
    seed(s);
    s.actualPixels();
    const viewport = s.activeView()!.viewport;
    const wheel = {
      deltaX: 1,
      deltaY: 0,
      deltaMode: 1,
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      offsetX: 400,
      offsetY: 300,
    };
    const originalY = viewport.panY;
    s.handleCanvasWheel(wheel);
    expect(viewport.zoom).toBe(1);
    s.handleCanvasWheel({ ...wheel, deltaX: 0, deltaY: 3, ctrlKey: false });
    expect(viewport.panY).toBe(originalY - 48);
  });

  it('第一次细粒度滚轮输入就以指针为中心缩放，反向输入立即生效', () => {
    s.setHostSize(800, 600, 1);
    seed(s);
    s.actualPixels();
    const viewport = s.activeView()!.viewport;
    const pointer = { x: 300, y: 240 };
    const anchor = viewport.toDoc(pointer);
    const wheel = {
      deltaX: 0,
      deltaY: -12,
      deltaMode: 0,
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      offsetX: pointer.x,
      offsetY: pointer.y,
    };

    s.handleCanvasWheel(wheel);
    expect(viewport.zoom).toBeGreaterThan(1);
    expect(viewport.toDoc(pointer).x).toBeCloseTo(anchor.x);
    expect(viewport.toDoc(pointer).y).toBeCloseTo(anchor.y);

    s.handleCanvasWheel({ ...wheel, deltaY: 12 });
    expect(viewport.zoom).toBeCloseTo(1);
  });

  it('切换图层时提交原图层的不透明度，且先于后续显隐操作', () => {
    seed(s);
    const background = s.activeLayer!.id;
    s.createLayer();
    const top = s.activeLayer!.id;
    s.previewLayerOpacity(top, 60);
    s.selectLayer(background);
    expect(s.activeLayer?.opacity).toBe(100);
    s.toggleVisibility(top);

    s.undo();
    expect(s.activeSummary?.undoLabel).toBe('图层不透明度');
    s.undo();
    expect(s.activeSummary?.layers.find((layer) => layer.id === top)?.opacity).toBe(100);
  });

  it('打开图片新建标签，失败时提示', async () => {
    const image = { data: new Uint8ClampedArray([1, 2, 3, 255]), width: 1, height: 1 } as ImageData;
    const opened = documentFromImageData('假期', image, '背景');
    vi.mocked(importImageFile)
      .mockResolvedValueOnce(opened)
      .mockRejectedValueOnce(new ImportImageError('unsupported'));

    const n = await s.openFiles([
      new File([new Uint8Array([1])], '假期.png', { type: 'image/png' }),
      new File(['nope'], 'notes.txt', { type: 'text/plain' }),
    ]);
    expect(n).toBe(1);
    expect(s.activeSummary?.name).toBe('假期');
    expect(s.activeSummary?.dirty).toBe(false);
    expect(useUiStore().toast?.message).toContain('notes.txt');
  });

  it('打开 PDF 弹出导入对话框，确定后建成像素文档', async () => {
    const image = {
      data: new Uint8ClampedArray([10, 20, 30, 255]),
      width: 2,
      height: 2,
    } as ImageData;
    const destroy = vi.fn(async () => {});
    vi.mocked(loadPdfEngine).mockResolvedValue({
      openPdfSession: async () => ({
        destroy,
        meta: {
          fileName: '海报',
          pageCount: 2,
          pages: [
            { widthPt: 72, heightPt: 72 },
            { widthPt: 72, heightPt: 72 },
          ],
        },
        rasterize: vi.fn<PdfSession['rasterize']>(async (_choice, { onPage }) => {
          onPage({ name: '海报', image, scaled: false, resolution: 150 });
        }),
      }),
    });

    const pending = s.openFiles([
      new File([new Uint8Array([1])], '海报.pdf', { type: 'application/pdf' }),
    ]);
    const ui = useUiStore();
    await vi.waitFor(() => expect(ui.pdfImport?.pageCount).toBe(2));
    await ui.pdfImport!.onConfirm({ page: 1, allPages: false, ppi: 150 });
    expect(await pending).toBe(1);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(s.activeSummary?.name).toBe('海报');
    expect(s.activeSummary?.width).toBe(2);
    expect(s.activeSummary?.resolution).toBe(150);
  });

  it('取消栅格化时丢弃已处理的页，并继续等待另一个打开请求', async () => {
    let complete!: () => void;
    const renderComplete = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 } as ImageData;
    const inspectPdf = vi.fn(async (file: File) => ({
      fileName: file.name,
      pageCount: 1,
      pages: [{ widthPt: 72, heightPt: 72 }],
    }));
    const rasterizePdf = vi.fn<PdfSession['rasterize']>(async (_choice, { onPage, onProgress }) => {
      onPage({ name: '第一页', image, scaled: false, resolution: 150 });
      onProgress?.(0.5);
      await renderComplete;
    });
    const destroy = vi.fn(async () => {});
    vi.mocked(loadPdfEngine).mockResolvedValue({
      openPdfSession: async (file) => ({
        meta: await inspectPdf(file),
        rasterize: rasterizePdf,
        destroy,
      }),
    });

    const first = s.openFiles([new File(['pdf'], '第一份.pdf')]);
    const second = s.openFiles([new File(['pdf'], '第二份.pdf')]);
    const ui = useUiStore();
    await vi.waitFor(() => expect(ui.pdfImport?.fileName).toBe('第一份.pdf'));
    expect(inspectPdf).toHaveBeenCalledTimes(1);
    const rendering = ui.pdfImport!.onConfirm({ page: 1, allPages: true, ppi: 150 });
    expect(ui.pdfImport?.progress).toBe(0.5);
    ui.pdfImport!.onCancel();
    complete();
    await rendering;
    expect(await first).toBe(0);
    await vi.waitFor(() => expect(ui.pdfImport?.fileName).toBe('第二份.pdf'));
    expect(s.summaries).toHaveLength(0);
    ui.pdfImport!.onCancel();
    expect(await second).toBe(0);
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(ui.pdfImport).toBeNull();
  });

  it('加密 PDF 提示且不建档', async () => {
    vi.mocked(loadPdfEngine).mockResolvedValue({
      openPdfSession: vi.fn().mockRejectedValue(new ImportImageError('encrypted')),
    } as Awaited<ReturnType<typeof loadPdfEngine>>);
    const n = await s.openFiles([
      new File([new Uint8Array([1])], '锁.pdf', { type: 'application/pdf' }),
    ]);
    expect(n).toBe(0);
    expect(s.summaries).toHaveLength(0);
    expect(useUiStore().toast?.message).toContain('锁.pdf');
    expect(useUiStore().toast?.message).toContain('加密');
  });

  it('向下合并与复制图层到新文档', () => {
    seed(s);
    s.createLayer();
    expect(names(s)).toEqual(['背景', '图层 1']);
    s.mergeDown();
    expect(names(s)).toEqual(['背景']);
    expect(useUiStore().confirm).toBeNull();
    s.undo();
    expect(names(s)).toEqual(['背景', '图层 1']);
    s.duplicateLayerTo({ name: '拷贝', targetId: 'new' });
    expect(s.summaries).toHaveLength(2);
    expect(s.activeSummary?.layers.map((l) => l.name)).toEqual(['拷贝']);
    expect(s.activeSummary?.width).toBe(1920);
  });

  it('无法保持外观的向下合并会提示盖印，且只对发起操作的标签生效', () => {
    s.createNewDocument({
      name: '',
      width: 1,
      height: 1,
      background: 'white',
      foregroundHex: '#000000',
    });
    const first = s.activeDocument()!;
    writePixels(
      first.layers[0]!.surface,
      { data: new Uint8ClampedArray([100, 100, 100, 255]), width: 1, height: 1 },
      0,
      0,
    );
    s.createLayer();
    s.createLayer();
    writePixels(
      first.activeLayer!.surface,
      { data: new Uint8ClampedArray([200, 200, 200, 255]), width: 1, height: 1 },
      0,
      0,
    );
    s.setLayerBlendMode(first.activeLayerId, 'multiply');
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2']);
    s.mergeDown();
    const ui = useUiStore();
    expect(ui.confirm?.title).toBe('无法向下合并');
    expect(first.layers).toHaveLength(3);

    s.createNewDocument({
      name: '',
      width: 2,
      height: 2,
      background: 'white',
      foregroundHex: '#000000',
    });
    const second = s.activeDocument()!;
    ui.acceptConfirm();
    expect(first.layers).toHaveLength(3);
    expect(second.layers).toHaveLength(1);

    s.activateTab(first.id);
    s.mergeDown();
    ui.acceptConfirm();
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2', '图层 3']);
    expect(s.activeLayer?.name).toBe('图层 3');
    s.undo();
    expect(names(s)).toEqual(['背景', '图层 1', '图层 2']);
  });

  it('像素操作前确认栅格化文字图层', () => {
    seed(s);
    const d = s.activeDocument()!;
    d.layers[0]!.text = {
      content: '字',
      fontFamily: 'sans-serif',
      fontSizePx: 12,
      color: { r: 0, g: 0, b: 0, a: 255 },
      align: 'left',
    };
    s.replaceSummary(d.id);
    expect(s.activeLayer?.isText).toBe(true);
    useShellStore().setForeground('#ff0000');
    s.fillForeground();
    expect(d.layers[0]!.isText).toBe(true);
    useUiStore().acceptConfirm();
    expect(d.layers[0]!.isText).toBe(false);
    expect(d.history.undoLabel).toBe('填充');
    s.undo();
    expect(d.history.undoLabel).toBe('栅格化');
    s.undo();
    expect(d.layers[0]!.isText).toBe(true);
  });

  it('位置输入只修改指定坐标，并按一次手势撤销与重做', () => {
    seed(s);
    const doc = s.activeDocument()!;
    const layer = doc.activeLayer!;
    layer.y = 150000;
    s.previewLayerOrigin('x', 12);
    s.previewLayerOrigin('x', 18);
    s.commitLayerOrigin();

    expect(s.activeLayer).toMatchObject({ x: 18, y: 150000 });
    expect(doc.history.undoCount).toBe(1);
    s.undo();
    expect(s.activeLayer).toMatchObject({ x: 0, y: 150000 });
    s.redo();
    expect(s.activeLayer).toMatchObject({ x: 18, y: 150000 });
  });

  it('导出将正在调整的图层位置计入当前修订', async () => {
    seed(s);
    const doc = s.activeDocument()!;
    const revision = doc.history.contentRevision;
    s.previewLayerOrigin('y', -30);
    vi.mocked(encodeDocument).mockResolvedValueOnce(new Blob(['encoded'], { type: 'image/png' }));

    const result = await s.encodeForExport(doc.id, { format: 'png', quality: 90 });
    expect(result.revision).toBeGreaterThan(revision);
    expect(result.revision).toBe(doc.history.contentRevision);
    s.confirmExport(result);
    expect(s.activeSummary?.dirty).toBe(false);
    s.undo();
    expect(s.activeLayer?.y).toBe(0);
    expect(s.activeSummary?.dirty).toBe(true);
  });

  it('导出合成图片不清除分层修改，关闭时可以保存工程', async () => {
    seed(s);
    s.createLayer();
    const id = s.activeSummary!.id;
    vi.mocked(encodeDocument).mockResolvedValue(new Blob());
    s.confirmExport(await s.encodeForExport(id, { format: 'png', quality: 90 }));
    expect(s.activeSummary?.dirty).toBe(true);
    s.requestCloseTab(id);
    useUiStore().confirm!.onSave!();
    s.confirmExport(await s.encodeForExport(id, { format: 'ops', quality: 90 }));
    expect(s.summaries).toHaveLength(0);
  });
  it('导出只记录来源文档中已编码的修订', async () => {
    seed(s);
    s.createLayer();
    const sourceId = s.activeSummary!.id;
    vi.mocked(encodeDocument).mockResolvedValueOnce(new Blob(['encoded'], { type: 'image/png' }));
    const encoding = s.encodeForExport(sourceId, { format: 'ops', quality: 90 });
    s.createLayer();
    seed(s);
    s.createLayer();
    s.confirmExport(await encoding);
    expect(s.activeSummary?.dirty).toBe(true);
    s.activateTab(sourceId);
    expect(s.activeSummary?.dirty).toBe(true);
    s.undo();
    expect(s.activeSummary?.dirty).toBe(false);
  });

  it('非编辑态调整文字样式会重渲染并一步撤销，同时更新新建默认', () => {
    seed(s);
    s.setHostSize(400, 300, 1);
    const shell = useShellStore();
    shell.setTool('text');
    s.syncTool();
    const ctx = s.makeToolContext()!;
    const tool = new TextTool();
    tool.pointerDown(pointer(40, 40), ctx);
    tool.setContent('Hi', ctx);
    expect(tool.commit(ctx)).toBe(true);
    const layer = s.activeDocument()!.activeLayer!;
    expect(layer.text?.fauxBold).toBe(false);
    s.patchTextStyle({ fauxBold: true, tracking: 200 });
    expect(layer.text?.fauxBold).toBe(true);
    expect(layer.text?.tracking).toBe(200);
    expect(shell.toolOptions.text.fauxBold).toBe(true);
    expect(s.activeDocument()!.history.undoLabel).toBe('编辑文字');
    s.undo();
    expect(layer.text?.fauxBold).toBe(false);
    expect(layer.text?.tracking ?? 0).toBe(0);
    expect(shell.toolOptions.text.fauxBold).toBe(false);
  });

  it('切换文档和删除图层后回显新选中文字图层的样式', () => {
    const shell = useShellStore();
    shell.setTool('text');
    s.syncTool();
    const tool = new TextTool();
    function addText(content: string, x: number, fontSize: number) {
      s.patchTextStyle({ fontSize });
      const ctx = s.makeToolContext()!;
      tool.pointerDown(pointer(x, 40), ctx);
      tool.setContent(content, ctx);
      expect(tool.commit(ctx)).toBe(true);
    }

    seed(s);
    addText('第一层', 40, 30);
    s.selectLayer(s.activeDocument()!.layers[0]!.id);
    addText('第二层', 500, 45);
    const first = s.activeDocument()!;
    seed(s);
    addText('第二份文档', 40, 64);
    const second = s.activeDocument()!;
    s.activateTab(first.id);
    expect(shell.toolOptions.text.fontSize).toBe(45);
    // 新文字插在背景上方，删除原先位于其上方的文字层后会选中它。
    s.selectLayer(first.layers[2]!.id);
    s.deleteLayer(first.activeLayerId);
    expect(first.activeLayer?.text?.content).toBe('第二层');
    expect(shell.toolOptions.text.fontSize).toBe(45);
    s.patchTextStyle({ underline: true });
    expect(first.activeLayer?.text?.fontSizePx).toBe(45);
    s.activateTab(second.id);
    expect(shell.toolOptions.text.fontSize).toBe(64);
    expect(shell.toolOptions.text.underline).toBe(false);
  });

  it('超限文字样式在松手前同步提交时回滚，之后仍可再次调整', () => {
    seed(s);
    useShellStore().setTool('text');
    s.syncTool();
    const ctx = s.makeToolContext()!;
    const tool = new TextTool();
    tool.pointerDown(pointer(40, 40), ctx);
    tool.setContent('A', ctx);
    expect(tool.commit(ctx)).toBe(true);
    const doc = s.activeDocument()!;
    const layer = doc.activeLayer!;
    const original = layer.surface;
    const revision = doc.history.revision;
    s.patchTextStyle({ fontSize: 1000, scaleY: 1000 }, true);
    s.commitTextStyleGesture();
    expect(useUiStore().toast).toBeTruthy();
    expect(doc.history.revision).toBe(revision);
    expect(layer.surface).toBe(original);
    expect(useShellStore().toolOptions.text).toMatchObject({ fontSize: 24, scaleY: 100 });
    s.patchTextStyle({ tracking: 200 }, true);
    s.commitTextStyleGesture();
    expect(layer.text?.tracking).toBe(200);
    expect(doc.history.revision).toBe(revision + 1);
  });

  it('全选、拷贝、粘贴、剪切与通过拷贝的图层', async () => {
    s.createNewDocument({
      name: '',
      width: 8,
      height: 6,
      background: 'white',
      foregroundHex: '#000000',
    });
    const doc = s.activeDocument()!;
    writePixels(
      doc.activeLayer!.surface,
      { data: new Uint8ClampedArray([10, 20, 30, 255]), width: 1, height: 1 },
      2,
      1,
    );
    s.selectAll();
    expect(doc.selection?.bounds).toEqual({ x: 0, y: 0, width: 8, height: 6 });
    s.copy();
    await s.paste();
    expect(names(s)).toEqual(['背景', '图层 1']);
    expect(s.activeLayer?.name).toBe('图层 1');
    expect(s.activeDocument()!.activeLayer?.x).toBe(0);
    s.undo();
    expect(names(s)).toEqual(['背景']);

    doc.selection = Selection.fromRect(8, 6, { x: 2, y: 1, width: 1, height: 1 });
    s.replaceSummary(doc.id);
    s.duplicateLayer(doc.activeLayerId);
    expect(doc.activeLayer?.surface.width).toBe(8);
    expect(doc.activeLayer?.surface.height).toBe(6);
    s.undo();
    s.duplicateActiveLayer();
    expect(names(s)).toEqual(['背景', '背景 副本']);
    const copy = s.activeDocument()!.activeLayer!;
    expect(copy.x).toBe(2);
    expect(copy.y).toBe(1);
    expect([...readPixels(copy.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual([
      10, 20, 30, 255,
    ]);

    s.cut();
    expect([
      ...readPixels(copy.surface, { x: 0, y: 0, width: 1, height: 1 }).data.slice(3, 4),
    ]).toEqual([0]);
  });

  it('文字图层剪切确认后可一步撤销并恢复可编辑文字', () => {
    seed(s);
    useShellStore().setTool('text');
    s.syncTool();
    const tool = new TextTool();
    const ctx = s.makeToolContext()!;
    tool.pointerDown(pointer(40, 40), ctx);
    tool.setContent('剪切测试', ctx);
    expect(tool.commit(ctx)).toBe(true);
    const doc = s.activeDocument()!;
    const layer = doc.activeLayer!;
    const undoCount = doc.history.undoCount;
    s.cut();
    expect(layer.text?.content).toBe('剪切测试');
    useUiStore().confirm?.onOk();
    expect(layer.text).toBeUndefined();
    expect(doc.history.undoCount).toBe(undoCount + 1);
    s.undo();
    expect(layer.text?.content).toBe('剪切测试');
  });

  it('锁定图层后不能填充、删除或重排，显隐和撤销仍可用', () => {
    seed(s);
    s.createLayer();
    const doc = s.activeDocument()!;
    const top = doc.layers[1]!;
    s.toggleLayerLock(top.id);
    expect(top.locked).toBe(true);
    expect(doc.history.undoLabel).toBe('锁定图层');

    const before = [...readPixels(top.surface, { x: 0, y: 0, width: 1, height: 1 }).data];
    s.fillForeground();
    expect([...readPixels(top.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual(before);

    s.deleteLayer(top.id);
    expect(doc.layers).toHaveLength(2);
    s.moveLayer(1, 0);
    expect(doc.layers[1]!.id).toBe(top.id);

    s.toggleVisibility(top.id);
    expect(top.visible).toBe(false);
    s.undo();
    expect(top.visible).toBe(true);
    s.undo();
    expect(top.locked).toBe(false);
    s.fillForeground();
    expect(readPixels(top.surface, { x: 0, y: 0, width: 1, height: 1 }).data[3]).toBe(255);
  });
});

it('创建调整层把羽化选区转为蒙版，撤销一次恢复原选区', async () => {
  const { createAdjustment } = await import('../../src/app/adjustments');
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
