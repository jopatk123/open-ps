// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument, validateDocumentSize } from '../../src/document/createDocument';
import { AddLayerCommand } from '../../src/document/history/commands/AddLayerCommand';
import { RemoveLayerCommand } from '../../src/document/history/commands/RemoveLayerCommand';
import { ReorderLayerCommand } from '../../src/document/history/commands/ReorderLayerCommand';
import { ReorderLayersCommand } from '../../src/document/history/commands/ReorderLayersCommand';
import {
  SetLayerPropsCommand,
  snapshotLayerProps,
} from '../../src/document/history/commands/SetLayerPropsCommand';
import { Layer } from '../../src/document/Layer';
import { isSoftwareCanvas } from '../../src/document/surface';
import { RGBA_WHITE } from '../../src/lib/color';

function names(doc: { layers: Array<{ name: string }> }): string[] {
  return doc.layers.map((l) => l.name);
}

function doc() {
  return createDocument({
    name: '未命名-1',
    width: 8,
    height: 6,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}

describe('文档命令', () => {
  it('新建文档尺寸校验与白底填充', () => {
    expect(validateDocumentSize(0, 10)).toBe('invalid-size');
    expect(validateDocumentSize(8193, 10)).toBe('invalid-size');
    expect(validateDocumentSize(8192, 8192)).toBe('too-many-pixels');
    expect(validateDocumentSize(8000, 8000)).toBeNull();
    expect(validateDocumentSize(8001, 8000)).toBe('too-many-pixels');
    expect(validateDocumentSize(1920, 1080)).toBeNull();

    const d = doc();
    expect(d.layers).toHaveLength(1);
    expect(d.dirty).toBe(false);
    const surface = d.layers[0]!.surface;
    expect(isSoftwareCanvas(surface)).toBe(true);
    if (isSoftwareCanvas(surface)) {
      expect([...surface.data.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    }
  });

  it('新建 / 删除 / 重排图层可撤销重做', () => {
    const d = doc();
    const added = new Layer({ name: '图层 1', width: 8, height: 6 });
    d.execute(
      new AddLayerCommand({
        layer: added,
        index: 1,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    expect(names(d)).toEqual(['背景', '图层 1']);
    expect(d.activeLayer?.name).toBe('图层 1');
    expect(d.nextLayerNumber).toBe(2);
    expect(d.history.undoLabel).toBe('新建图层');

    d.execute(new ReorderLayerCommand({ from: 1, to: 0, label: '排列图层' }));
    expect(names(d)).toEqual(['图层 1', '背景']);

    const top = d.layers[1]!;
    d.execute(
      new RemoveLayerCommand({
        layerId: top.id,
        nextActiveId: d.layers[0]!.id,
        label: '删除图层',
      }),
    );
    expect(names(d)).toEqual(['图层 1']);

    d.undo();
    expect(names(d)).toEqual(['图层 1', '背景']);
    d.undo();
    expect(names(d)).toEqual(['背景', '图层 1']);
    d.undo();
    expect(names(d)).toEqual(['背景']);
    expect(d.dirty).toBe(false);

    d.redo();
    d.redo();
    d.redo();
    expect(names(d)).toEqual(['图层 1']);
  });

  it('一次替换图层顺序可撤销', () => {
    const d = doc();
    const extra = new Layer({ name: '图层 1', width: 8, height: 6 });
    d.execute(
      new AddLayerCommand({
        layer: extra,
        index: 1,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    const before = d.layers.map((layer) => layer.id);
    d.execute(
      new ReorderLayersCommand({
        before,
        after: [extra.id, before[0]!],
        label: '排列图层',
      }),
    );
    expect(names(d)).toEqual(['图层 1', '背景']);
    d.undo();
    expect(names(d)).toEqual(['背景', '图层 1']);
  });

  it('SetLayerProps 修改显隐、名称、不透明度、混合模式和锁定', () => {
    const d = doc();
    const layer = d.layers[0]!;
    const before = snapshotLayerProps(layer);
    d.execute(
      new SetLayerPropsCommand({
        layerId: layer.id,
        before,
        after: {
          ...before,
          visible: false,
          name: '天空',
          opacity: 0.5,
          blendMode: 'multiply',
          locked: true,
        },
        label: '图层属性',
      }),
    );
    expect(layer.visible).toBe(false);
    expect(layer.name).toBe('天空');
    expect(layer.opacity).toBe(0.5);
    expect(layer.blendMode).toBe('multiply');
    expect(layer.locked).toBe(true);
    d.undo();
    expect(layer.visible).toBe(true);
    expect(layer.name).toBe('背景');
    expect(layer.opacity).toBe(1);
    expect(layer.blendMode).toBe('normal');
    expect(layer.locked).toBe(false);
  });

  it('按不存在的图层 ID 删除时保留文档内容与历史', () => {
    const d = doc();
    expect(() =>
      d.execute(
        new RemoveLayerCommand({ layerId: 'missing', nextActiveId: '', label: '删除图层' }),
      ),
    ).toThrow();
    expect(names(d)).toEqual(['背景']);
    expect(d.history.canUndo).toBe(false);
  });

  it('切换当前图层不入历史', () => {
    const d = doc();
    const extra = new Layer({ name: '图层 1', width: 8, height: 6 });
    d.execute(
      new AddLayerCommand({
        layer: extra,
        index: 1,
        prevActiveId: d.activeLayerId,
        numberDelta: 1,
        label: '新建图层',
      }),
    );
    d.selectLayer(d.layers[0]!.id);
    expect(d.history.undoCount).toBe(1);
    expect(d.activeLayer?.name).toBe('背景');
  });
});
