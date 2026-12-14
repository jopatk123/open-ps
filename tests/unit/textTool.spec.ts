// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { beginTextStyleGesture, tryApplyTextSource } from '../../src/app/textStyleSession';
import { createDocument } from '../../src/document/createDocument';
import { rasterizeCommand } from '../../src/document/ops/rasterize';
import { RGBA_WHITE } from '../../src/lib/color';
import { TextTool } from '../../src/tools/text/TextTool';
import { pointer, toolContext } from './toolContext';

function doc() {
  return createDocument({
    name: 't',
    width: 80,
    height: 40,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}

describe('文字工具', () => {
  it('提交后新建可再编辑的文字图层，空内容不建层', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new TextTool();
    tool.pointerDown(pointer(8, 6), ctx);
    expect(tool.editing()).toBe(true);
    expect(tool.commit(ctx)).toBe(false);
    expect(d.layers).toHaveLength(1);

    tool.pointerDown(pointer(8, 6), ctx);
    tool.setContent('Hello', ctx);
    expect(tool.commit(ctx)).toBe(true);
    expect(d.layers).toHaveLength(2);
    const layer = d.activeLayer!;
    expect(layer.isText).toBe(true);
    expect(layer.name).toBe('Hello');
    expect(layer.text?.content).toBe('Hello');
    expect(d.history.undoLabel).toBe('文字');
    d.undo();
    expect(d.layers).toHaveLength(1);
  });

  it('Esc 取消编辑；再编辑可改字并一步撤销', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new TextTool();
    tool.pointerDown(pointer(8, 6), ctx);
    tool.setContent('Hi', ctx);
    tool.commit(ctx);
    const layer = d.activeLayer!;
    const originalMask = new Uint8Array(layer.surface.width * layer.surface.height).fill(128);
    layer.mask = originalMask;

    tool.pointerDown(pointer(layer.x + 4, layer.y + 4), ctx);
    expect(tool.editing()).toBe(true);
    expect(tool.keyDown({ code: 'Escape' } as KeyboardEvent, ctx)).toBe(true);
    expect(layer.text?.content).toBe('Hi');

    tool.pointerDown(pointer(layer.x + 4, layer.y + 4), ctx);
    tool.setContent('Hey', ctx);
    expect(tool.keyDown({ code: 'Enter', ctrlKey: true } as KeyboardEvent, ctx)).toBe(true);
    expect(layer.text?.content).toBe('Hey');
    expect(layer.mask?.length).toBe(layer.surface.width * layer.surface.height);
    expect(layer.mask?.[0]).toBe(128);
    d.undo();
    expect(layer.text?.content).toBe('Hi');
    expect(layer.mask).toEqual(originalMask);
    d.redo();
    expect(layer.text?.content).toBe('Hey');
    expect(layer.mask?.[0]).toBe(128);
  });

  it('改字跟随自动图层名，保留手动命名，清空后可撤销', () => {
    const d = doc(),
      ctx = toolContext(d),
      tool = new TextTool();
    for (const content of ['旧标题', '新标题']) {
      tool.pointerDown(pointer(8, 6), ctx);
      tool.setContent(content, ctx);
      tool.commit(ctx);
      expect(d.activeLayer?.name).toBe(content);
    }
    d.undo();
    expect(d.activeLayer?.name).toBe('旧标题');
    d.redo();
    d.activeLayer!.name = '手动';
    for (const content of ['正文', '  ']) {
      tool.pointerDown(pointer(8, 6), ctx);
      tool.setContent(content, ctx);
      tool.commit(ctx);
    }
    expect(d.layers).toHaveLength(1);
    d.undo();
    expect(d.activeLayer?.name).toBe('手动');
    expect(d.activeLayer?.text?.content).toBe('正文');
  });

  it('Shift 单击文字可在原位置另建一层', () => {
    const d = doc(),
      ctx = toolContext(d),
      tool = new TextTool();
    for (const content of ['A', 'B']) {
      tool.pointerDown({ ...pointer(8, 6), shift: true }, ctx);
      tool.setContent(content, ctx);
      tool.commit(ctx);
    }
    expect(d.layers).toHaveLength(3);
  });

  it('栅格化丢掉文字信息且可撤销', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new TextTool();
    tool.pointerDown(pointer(8, 6), ctx);
    tool.setContent('T', ctx);
    tool.commit(ctx);
    const layer = d.activeLayer!;
    const cmd = rasterizeCommand(layer, '栅格化');
    expect(cmd).not.toBeNull();
    d.execute(cmd!);
    expect(layer.isText).toBe(false);
    d.undo();
    expect(layer.isText).toBe(true);
    expect(layer.text?.content).toBe('T');
  });

  it('同一文字样式手势中先缩小再还原，保留原蒙版边缘灰度', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new TextTool();
    tool.pointerDown(pointer(8, 6), ctx);
    tool.setContent('Hello', ctx);
    expect(tool.commit(ctx)).toBe(true);
    const layer = d.activeLayer!;
    const source = layer.text!;
    const width = layer.surface.width;
    const originalMask = new Uint8Array(width * layer.surface.height).fill(255);
    originalMask[width - 1] = 64;
    layer.mask = originalMask;
    const gesture = beginTextStyleGesture(d, layer)!;

    expect(tryApplyTextSource(d, layer, { ...source, fontSizePx: 8 }, gesture).ok).toBe(true);
    expect(layer.surface.width).toBeLessThan(width);
    expect(tryApplyTextSource(d, layer, source, gesture).ok).toBe(true);
    expect(layer.mask).toEqual(originalMask);
  });

  it('文字图层在编辑期间被锁定时，提交会释放编辑器并保留原文', () => {
    const d = doc();
    const ctx = toolContext(d);
    const tool = new TextTool();
    const start = pointer(8, 6);
    tool.pointerDown(start, ctx);
    tool.setContent('原文', ctx);
    expect(tool.commit(ctx)).toBe(true);
    const layer = d.activeLayer!;
    const hit = pointer(layer.x + 4, layer.y + 4);
    tool.pointerDown(hit, ctx);
    tool.setContent('改过', ctx);
    const revision = d.history.revision;
    layer.locked = true;

    expect(tool.commit(ctx)).toBe(false);
    expect(tool.editing()).toBe(false);
    expect(layer.text?.content).toBe('原文');
    expect(d.history.revision).toBe(revision);
    tool.pointerDown(hit, ctx);
    expect(tool.editing()).toBe(false);
  });

  it('超限时保留文字草稿和原图层，可缩短后再提交', () => {
    const d = doc();
    const reportLayerSurfaceTooLarge = vi.fn();
    const ctx = toolContext(d, { reportLayerSurfaceTooLarge });
    const tool = new TextTool();
    tool.pointerDown(pointer(8, 6), ctx);
    tool.setContent('原文', ctx);
    expect(tool.commit(ctx)).toBe(true);
    const layer = d.activeLayer!;
    const surface = layer.surface;
    const revision = d.history.revision;

    tool.pointerDown(pointer(8, 6), ctx);
    tool.setContent('字'.repeat(9000), ctx);
    expect(tool.commit(ctx)).toBe(false);
    expect(reportLayerSurfaceTooLarge).toHaveBeenCalledOnce();
    expect(tool.editing()).toBe(true);
    expect(layer.surface).toBe(surface);
    expect(layer.text?.content).toBe('原文');
    expect(d.history.revision).toBe(revision);

    tool.setContent('改过', ctx);
    expect(tool.commit(ctx)).toBe(true);
    expect(layer.text?.content).toBe('改过');
  });
});
