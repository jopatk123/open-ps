import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../../src/app/stores/ui';
import { useWorkspaceStore } from '../../src/app/stores/workspace';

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
  });

  it('启动时没有文档，新建后标题格式与 CS5 一致', () => {
    expect(s.summaries).toHaveLength(0);
    seed(s);
    expect(s.activeSummary?.title).toBe('未命名-1 @ 100% (背景, RGB/8)');
    expect(names(s)).toEqual(['背景']);
    seed(s);
    expect(s.summaries.map((t) => t.name)).toEqual(['未命名-1', '未命名-2']);
  });

  it('透明背景底层命名为图层 1', () => {
    seed(s, 'transparent');
    expect(names(s)).toEqual(['图层 1']);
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

    s.previewLayerOpacity(l.id, 140);
    s.commitLayerOpacity();
    expect(s.activeLayer?.opacity).toBe(100);

    s.previewLayerOpacity(l.id, 40);
    s.commitLayerOpacity();
    expect(s.activeLayer?.opacity).toBe(40);

    s.duplicateLayer(l.id);
    expect(names(s)).toEqual(['天空', '天空 副本', '背景']);
    expect(s.activeLayer?.visible).toBe(false);

    s.undo();
    expect(names(s)).toEqual(['天空', '背景']);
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
});
