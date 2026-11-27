import { describe, expect, it } from 'vitest';
import {
  commitLayerDrop,
  copyMoveDrag,
  locateLayerDrop,
  locateTabDrop,
  previewLayerDrop,
} from '../../src/app/crossDocumentDrag';
import { DocumentView } from '../../src/app/documentView';
import { Document } from '../../src/document/Document';
import { setGroupFocus } from '../../src/document/groupSession';
import { Layer } from '../../src/document/Layer';
import { LayerGroup } from '../../src/document/LayerGroup';
import { selectedLayerIds, setLayerSelection } from '../../src/document/layerSelection';
import { Selection } from '../../src/document/Selection';
import { readPixels } from '../../src/document/surface';
import { MoveTool } from '../../src/tools/move/MoveTool';
import { pointer, toolContext } from './toolContext';

function document(layers: Layer[], groups: LayerGroup[] = [], size = 20) {
  return new Document({ name: '测试', width: size, height: size, layers, groups });
}

function layer(name: string, x = 0, y = 0) {
  return new Layer({ name, x, y, width: 4, height: 4, fill: { r: 200, g: 0, b: 0, a: 255 } });
}

function dragFrom(source: Document, x: number, y: number) {
  const ctx = toolContext(source);
  const tool = new MoveTool();
  tool.pointerDown(pointer(x, y), ctx);
  return copyMoveDrag(source, tool.currentDrag(ctx)!)!;
}

describe('跨文档拖放', () => {
  it('复制多选图层的堆叠、相对位置和可编辑属性，在目标组内一步撤销与重做', () => {
    const base = layer('背景');
    const bottom = layer('像素', 3, 4);
    const top = layer('文字', 5, 7);
    top.text = {
      content: '文字',
      color: { r: 200, g: 0, b: 0, a: 255 },
      align: 'left',
      fontFamily: 'sans-serif',
      fontSizePx: 12,
    };
    top.mask = new Uint8Array(16).fill(128);
    top.blendMode = 'multiply';
    top.opacity = 0.6;
    const source = document([base, bottom, top]);
    source.setActiveLayer(top.id);
    setLayerSelection(source, [top.id, bottom.id], top.id);

    const below = layer('目标下');
    const above = layer('目标上');
    const container = new LayerGroup({ name: '目标组', memberIds: [below.id, above.id] });
    const target = document([below, above], [container]);
    target.setActiveLayer(below.id);
    const view = new DocumentView(target);
    view.setHostSize(120, 120, 1);

    const drag = dragFrom(source, 5, 6);
    const drop = locateLayerDrop(drag, view, view.viewport.toScreen({ x: 10, y: 12 }), false)!;
    const preview = previewLayerDrop(drag, view, drop)!;
    expect(target.layers).toEqual([below, above]);
    expect(target.history.revision).toBe(0);
    commitLayerDrop(drag, target, drop);
    const [copyBottom, copyTop] = drag.layers;
    expect(target.layers).toEqual([below, copyBottom, copyTop, above]);
    expect(target.activeLayerId).toBe(copyTop!.id);
    expect(selectedLayerIds(target)).toEqual([copyBottom!.id, copyTop!.id]);
    expect(target.groups[0]!.memberIds).toEqual(target.layers.map((item) => item.id));
    expect(copyBottom).toMatchObject({ name: '像素', x: 8, y: 10 });
    expect(copyTop).toMatchObject({
      text: top.text,
      x: 10,
      y: 13,
      opacity: 0.6,
      blendMode: 'multiply',
    });
    expect(copyTop!.surface).not.toBe(top.surface);
    expect(copyTop!.text).not.toBe(top.text);
    expect(copyTop!.mask).toEqual(top.mask);
    expect(copyTop!.mask).not.toBe(top.mask);
    expect(readPixels(view.compositor.composite(), preview.rect).data).toEqual(
      readPixels(preview.surface, { ...preview.rect, x: 0, y: 0 }).data,
    );
    expect([bottom.x, bottom.y, top.x, top.y, source.history.revision]).toEqual([3, 4, 5, 7, 0]);

    target.undo();
    expect(target.layers).toEqual([below, above]);
    expect(target.activeLayerId).toBe(below.id);
    expect(target.groups).toEqual([container]);
    target.redo();
    expect(target.groups[0]!.memberIds).toEqual(target.layers.map((item) => item.id));
    view.dispose();
  });

  it('整组副本保持组结构并插在目标组上方，支持 Shift 的两种放置方式', () => {
    const first = layer('组内下', 4, 3);
    const last = layer('组内上', 8, 5);
    const group = new LayerGroup({ name: '素材', memberIds: [first.id, last.id] });
    const source = document([first, last], [group]);
    setGroupFocus(source, group.id);
    const drag = dragFrom(source, 5, 4);

    const sibling = layer('目标组内下');
    const top = layer('目标组内上');
    const existing = new LayerGroup({ name: '目标组', memberIds: [sibling.id, top.id] });
    const target = document([sibling, top], [existing]);
    target.setActiveLayer(sibling.id);
    const view = new DocumentView(target);
    view.setHostSize(120, 120, 1);
    const drop = locateLayerDrop(drag, view, view.viewport.center(), true)!;
    expect(drop.offset).toEqual({ x: 0, y: 0 });
    const largeView = new DocumentView(document([layer('目标')], [], 40));
    largeView.setHostSize(120, 120, 1);
    expect(locateTabDrop(drag, view).offset).toEqual({ x: 0, y: 0 });
    expect(locateTabDrop(drag, largeView).rect).toEqual({ x: 16, y: 17, width: 8, height: 6 });
    expect(
      locateLayerDrop(drag, largeView, largeView.viewport.toScreen({ x: 1, y: 1 }), true)?.rect,
    ).toEqual({
      x: 16,
      y: 17,
      width: 8,
      height: 6,
    });
    expect(locateLayerDrop(drag, largeView, { x: -1, y: 1 }, false)).toBeNull();
    largeView.viewport.setZoomPercent(400);
    largeView.viewport.panBy(40, -40);
    expect(locateTabDrop(drag, largeView).rect).toEqual({ x: 9, y: 25, width: 8, height: 6 });
    commitLayerDrop(drag, target, drop);
    expect(target.layers).toEqual([sibling, top, ...drag.layers]);
    expect(target.groups).toEqual([existing, drag.group]);
    expect(drag.group).toMatchObject({
      name: group.name,
      memberIds: drag.layers.map((item) => item.id),
    });
    expect(drag.group!.id).not.toBe(group.id);
    target.undo();
    expect(target.layers).toEqual([sibling, top]);
    expect(target.groups).toEqual([existing]);
    largeView.dispose();
    view.dispose();
  });

  it('仅复制羽化选区，把蒙版透明度烘焙到副本并保留源选区和源像素', () => {
    const original = layer('带蒙版', 2, 2);
    original.mask = new Uint8Array(16).fill(128);
    const source = document([original]);
    const mask = new Uint8Array(400);
    mask[2 * 20 + 2] = 128;
    mask[2 * 20 + 3] = 255;
    const selection = Selection.fromMask(20, 20, mask);
    source.setSelection(selection);
    const drag = dragFrom(source, 2, 2);
    const [copy] = drag.layers;
    expect(copy).toMatchObject({ x: 2, y: 2 });
    expect(copy!.surface.width).toBe(2);
    expect(copy!.surface.height).toBe(1);
    expect(copy!.mask).toBeUndefined();
    const pixels = readPixels(copy!.surface, { x: 0, y: 0, width: 2, height: 1 }).data;
    expect([pixels[3], pixels[7]]).toEqual([64, 128]);
    expect(source.selection).toBe(selection);
    expect(readPixels(original.surface, { x: 0, y: 0, width: 1, height: 1 }).data[3]).toBe(255);
    expect(source.history.revision).toBe(0);
  });
});
