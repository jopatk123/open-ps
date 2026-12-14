import { defaultBrush } from '../../src/tools/brush/options';
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { cropCommand } from '../../src/document/ops/crop';
import { compositeLayers } from '../../src/document/ops/compositeLayers';
import { canvasSizeCommand } from '../../src/document/ops/canvasSize';
import { extractLayerSprite } from '../../src/document/ops/floatPixels';
import { imageSizeCommand } from '../../src/document/ops/imageSize';
import {
  invertMaskBytes,
  projectSelectionToMask,
  remappedMask,
} from '../../src/document/ops/layerMask';
import { mergeDownCommand, stampVisibleCommand } from '../../src/document/ops/merge';
import { Selection } from '../../src/document/Selection';
import { createSurface, readPixels, writePixels } from '../../src/document/surface';
import { encodeOps } from '../../src/export/encodeOps';
import { importOpsBytes } from '../../src/export/importOps';
import { parseOpsManifest } from '../../src/export/opsManifest';
import { utf8Decode } from '../../src/export/bytes';
import { unpackZip } from '../../src/export/zip';
import { RGBA_WHITE } from '../../src/lib/color';
import { hitTestLayer } from '../../src/tools/move/hitTestLayer';
import { MoveTool } from '../../src/tools/move/MoveTool';
import { BrushTool } from '../../src/tools/brush/BrushTool';
import { setMaskEditLayer } from '../../src/document/maskSession';
import { pointer, toolContext } from './toolContext';
import { replaceLayerMaskCommand } from '../../src/document/history/commands/SetLayerMaskCommand';
import { flattenDocument } from '../../src/export/encode';
import { LayerGroup } from '../../src/document/LayerGroup';

function solid(r: number, g: number, b: number, a = 255) {
  return { data: new Uint8ClampedArray([r, g, b, a]), width: 1, height: 1 };
}

describe('图层蒙版', () => {
  it('从羽化选区投影，画布外为 0，连续反相两次恢复', () => {
    const layer = new Layer({ name: 'a', width: 4, height: 2, x: 1, y: 0 });
    const mask = new Uint8Array(8);
    mask[1] = 255;
    mask[2] = 128;
    const selection = Selection.fromMask(
      6,
      2,
      (() => {
        const data = new Uint8Array(12);
        data[1] = 255;
        data[2] = 128;
        data[5] = 64;
        return data;
      })(),
    );
    const projected = projectSelectionToMask(layer, selection);
    expect([...projected]).toEqual([255, 128, 0, 0, 0, 0, 0, 0]);
    const twice = invertMaskBytes(invertMaskBytes(projected));
    expect([...twice]).toEqual([...projected]);
    layer.mask = mask;
    const moved = remappedMask(layer, { x: 0, y: 0, width: 5, height: 2 }, 255);
    expect(moved?.[0]).toBe(255);
    expect(moved?.[1]).toBe(0);
    expect(moved?.[2]).toBe(255);
    expect(moved?.[3]).toBe(128);
  });

  it('合成按灰度缩放源 Alpha，无蒙版层保持原路径', () => {
    const bg = new Layer({ name: '背景', width: 2, height: 1, fill: RGBA_WHITE });
    const fg = new Layer({
      name: '红',
      width: 2,
      height: 1,
      fill: { r: 255, g: 0, b: 0, a: 255 },
      mask: new Uint8Array([255, 0]),
    });
    const dest = createSurface(2, 1);
    compositeLayers([bg, fg], dest, { x: 0, y: 0, width: 2, height: 1 });
    expect([...readPixels(dest, { x: 0, y: 0, width: 2, height: 1 }).data]).toEqual([
      255, 0, 0, 255, 255, 255, 255, 255,
    ]);
  });

  it('完全遮住的像素可点穿，拷贝得到遮罩后的像素且不带蒙版', () => {
    const d = createDocument({
      name: 't',
      width: 2,
      height: 1,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const overlay = new Layer({
      name: '上',
      width: 2,
      height: 1,
      fill: { r: 255, g: 0, b: 0, a: 255 },
    });
    overlay.mask = new Uint8Array([0, 255]);
    d.insertLayer(overlay, 1);
    expect(hitTestLayer(d, { x: 0, y: 0 })?.name).toBe('背景');
    expect(hitTestLayer(d, { x: 1, y: 0 })?.name).toBe('上');
    const sprite = extractLayerSprite(overlay, null);
    expect(sprite?.pixels.data[3]).toBe(0);
    expect(sprite?.pixels.data[7]).toBe(255);
  });

  it('创建、反相、画笔与撤销逐步恢复，预览提交一致', () => {
    const d = createDocument({
      name: 't',
      width: 8,
      height: 8,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    writePixels(d.layers[0]!.surface, solid(0, 255, 0), 2, 3);
    d.setSelection(Selection.fromRect(8, 8, { x: 0, y: 0, width: 4, height: 4 }));
    const layer = d.layers[0]!;
    d.execute(
      replaceLayerMaskCommand(layer, projectSelectionToMask(layer, d.selection!), '创建蒙版'),
    );
    expect(layer.mask?.[2 * 8 + 2]).toBe(255);
    expect(layer.mask?.[5 * 8 + 2]).toBe(0);
    d.execute(replaceLayerMaskCommand(layer, invertMaskBytes(layer.mask!), '反相蒙版'));
    expect(layer.mask?.[2 * 8 + 2]).toBe(0);
    d.undo();
    expect(layer.mask?.[2 * 8 + 2]).toBe(255);
    setMaskEditLayer(d, layer.id);
    const tool = new BrushTool();
    let painted: string | null = null;
    const painting = toolContext(d, {
      options: {
        ...toolContext(d).options,
        brush: { ...defaultBrush(), size: 1, hardness: 100, opacity: 100, maskMode: 'hide' },
      },
      setLivePaint(paint) {
        if (paint) painted = paint.type;
      },
    });
    tool.pointerDown(pointer(2.01, 3.01), painting);
    tool.pointerUp(pointer(2.01, 3.01), painting);
    expect(painted).toBe('maskBrush');
    expect(layer.mask?.[3 * 8 + 2]).toBe(0);
    expect(d.history.undoLabel).toBe('蒙版画笔');
    d.undo();
    expect(layer.mask?.[3 * 8 + 2]).toBe(255);
  });

  it('裁剪和重采样同步蒙版，盖印烘焙为无蒙版层', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 4,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const layer = d.layers[0]!;
    layer.mask = new Uint8Array(16).fill(255);
    layer.mask[0] = 0;
    const cropped = cropCommand(d, { x: 0, y: 0, width: 2, height: 2 }, '裁剪');
    d.execute(cropped!);
    expect(d.layers[0]!.mask?.length).toBe(4);
    expect(d.layers[0]!.mask?.[0]).toBe(0);
    d.undo();
    const scaled = imageSizeCommand(d, {
      width: 2,
      height: 2,
      method: 'nearest',
      label: '图像大小',
    });
    d.execute(scaled!);
    expect(d.layers[0]!.mask?.length).toBe(4);
    d.undo();
    const stamp = stampVisibleCommand(d, '盖印可见图层', '图层 1');
    d.execute(stamp!);
    expect(d.layers.at(-1)?.mask).toBeUndefined();
  });

  it('偏移裁剪读取同一位置的蒙版，居中扩展画布时同步平移并显示填充', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: RGBA_WHITE,
    });
    const layer = d.activeLayer!;
    const original = new Uint8Array([0, 20, 40, 60, 80, 100, 120, 140]);
    layer.mask = original.slice();
    d.execute(cropCommand(d, { x: 1, y: 1, width: 2, height: 1 }, '裁剪')!);
    expect(layer.mask).toEqual(new Uint8Array([100, 120]));
    d.undo();
    expect(layer.mask).toEqual(original);

    d.execute(
      canvasSizeCommand(d, {
        width: 6,
        height: 2,
        relative: false,
        anchorX: 1,
        anchorY: 1,
        extend: 'white',
        foreground: RGBA_WHITE,
        label: '画布大小',
      })!,
    );
    const grown = new Uint8Array([255, 0, 20, 40, 60, 255, 255, 80, 100, 120, 140, 255]);
    expect(layer.mask).toEqual(grown);
    d.undo();
    expect(layer.mask).toEqual(original);
    d.redo();
    expect(layer.mask).toEqual(grown);
  });

  it('移动选区保留原始像素，目标位置的蒙版只作用一次', () => {
    const d = createDocument({
      name: 't',
      width: 4,
      height: 1,
      baseLayerName: '背景',
      nextLayerNumber: 1,
    });
    const layer = d.activeLayer!;
    writePixels(layer.surface, solid(255, 0, 0), 0, 0);
    layer.mask = new Uint8Array([0, 128, 255, 255]);
    d.setSelection(Selection.fromRect(4, 1, { x: 0, y: 0, width: 1, height: 1 }));
    const tool = new MoveTool();
    const ctx = toolContext(d);
    tool.keyDown({ code: 'ArrowRight' } as KeyboardEvent, ctx);
    const rect = { x: 1, y: 0, width: 1, height: 1 };
    expect(readPixels(layer.surface, rect).data[3]).toBe(255);
    const composite = createSurface(4, 1);
    compositeLayers(d.layers, composite, rect);
    expect(readPixels(composite, rect).data[3]).toBe(128);
    expect(layer.mask).toEqual(new Uint8Array([0, 128, 255, 255]));
  });

  it('工程往返保留蒙版，旧工程缺省无蒙版，带组与蒙版写 schema 2', async () => {
    const d = createDocument({
      name: '蒙版',
      width: 2,
      height: 1,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const overlay = new Layer({
      name: '上',
      width: 2,
      height: 1,
      fill: { r: 10, g: 20, b: 30, a: 255 },
      opacity: 0.5,
      blendMode: 'multiply',
      mask: new Uint8Array([0, 200]),
    });
    d.insertLayer(overlay, 1);
    const group = new LayerGroup({ name: '组', memberIds: [overlay.id] });
    d.setGroups([group]);
    expect(hitTestLayer(d, { x: 0, y: 0 })?.name).toBe('背景');
    expect(hitTestLayer(d, { x: 1, y: 0 })?.id).toBe(overlay.id);
    const bounds = { x: 0, y: 0, width: 2, height: 1 };
    const screen = createSurface(2, 1);
    compositeLayers(d.layers, screen, bounds, { groups: d.groups });
    const visible = readPixels(screen, bounds).data;
    expect([...visible]).toEqual([255, 255, 255, 255, 159, 163, 167, 255]);
    expect(readPixels(flattenDocument(d, 'png'), bounds).data).toEqual(visible);
    d.execute(stampVisibleCommand(d, '盖印可见图层', '盖印')!);
    expect(readPixels(d.activeLayer!.surface, bounds).data).toEqual(visible);
    d.undo();
    expect(d.layers[1]?.mask).toEqual(new Uint8Array([0, 200]));
    const bytes = await encodeOps(d);
    const opened = await importOpsBytes(bytes);
    expect([...opened.layers[1]!.mask!]).toEqual([0, 200]);
    expect(opened.groups[0]?.memberIds).toEqual([overlay.id]);
    expect(readPixels(flattenDocument(opened, 'png'), bounds).data).toEqual(visible);
    opened.setGroups([new LayerGroup({ ...group, visible: false })]);
    expect(hitTestLayer(opened, { x: 1, y: 0 })?.name).toBe('背景');
    expect([...readPixels(flattenDocument(opened, 'png'), bounds).data]).toEqual([
      255, 255, 255, 255, 255, 255, 255, 255,
    ]);
    const entries = await unpackZip(bytes);
    const json = utf8Decode(entries.find((entry) => entry.name === 'manifest.json')!.data);
    const manifest = parseOpsManifest(json);
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.requiredFeatures).toEqual(['groups', 'masks']);
    expect(manifest.layers[1]?.mask).toBe(`masks/${overlay.id}.png`);

    const plain = parseOpsManifest(
      JSON.stringify({
        schemaVersion: 1,
        kind: 'open-ps-project',
        name: '旧',
        width: 1,
        height: 1,
        activeLayerId: 'a',
        nextLayerNumber: 2,
        layers: [
          {
            id: 'a',
            name: '背景',
            visible: true,
            opacity: 1,
            blendMode: 'normal',
            x: 0,
            y: 0,
            file: 'layers/a.png',
            text: null,
          },
        ],
      }),
    );
    expect(plain.layers[0]!.mask).toBeUndefined();
  });

  it('向下合并烘焙遮罩结果，输出层不再带蒙版', () => {
    const d = createDocument({
      name: 't',
      width: 1,
      height: 1,
      baseLayerName: '背景',
      nextLayerNumber: 2,
      fill: RGBA_WHITE,
    });
    const top = new Layer({
      name: '上',
      width: 1,
      height: 1,
      fill: { r: 255, g: 0, b: 0, a: 255 },
      mask: new Uint8Array([0]),
    });
    d.insertLayer(top, 1);
    d.setActiveLayer(top.id);
    const cmd = mergeDownCommand(d, '向下合并');
    expect(cmd).not.toBeNull();
    d.execute(cmd!);
    expect(d.layers).toHaveLength(1);
    expect(d.layers[0]!.mask).toBeUndefined();
    expect([...readPixels(d.layers[0]!.surface, { x: 0, y: 0, width: 1, height: 1 }).data]).toEqual(
      [255, 255, 255, 255],
    );
  });
});
