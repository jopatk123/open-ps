// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { Layer } from '../../src/document/Layer';
import { LayerGroup } from '../../src/document/LayerGroup';
import { Selection } from '../../src/document/Selection';
import { RGBA_WHITE } from '../../src/lib/color';
import { applyScale, handlePoint } from '../../src/lib/affine';
import { collectTargets, snapAngle, snapMove, snapScale } from '../../src/tools/transform/snapping';
import { ToolManager } from '../../src/tools/ToolManager';
import { pointer, toolContext } from './toolContext';

const start = { cx: 40, cy: 40, width: 40, height: 20, rotation: 0 };
const targets = { x: [100], y: [80] };
function documentForSnap() {
  return createDocument({
    name: 'test',
    width: 200,
    height: 160,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
}
describe('自由变换智能吸附', () => {
  it('以其他可见图层的有效内容建立目标，跳过自身、隐藏组、透明层和空层', () => {
    const doc = documentForSnap();
    doc.activeLayer!.x = 3;
    const init = { name: 'test', x: 30, y: 10, width: 4, height: 2, fill: RGBA_WHITE };
    const hidden = new Layer({ ...init, x: 51 });
    doc.groups.push(new LayerGroup({ name: '隐藏', visible: false, memberIds: [hidden.id] }));
    for (const layer of [
      hidden,
      new Layer({ ...init, opacity: 0 }),
      new Layer({ ...init, visible: false }),
      new Layer({ ...init, fill: undefined }),
      new Layer({ ...init, mask: new Uint8Array([0, 255, 255, 0, 0, 255, 255, 0]) }),
    ])
      doc.insertLayer(layer, 0);
    expect(collectTargets(doc)).toEqual({
      x: [0, 100, 200, 31, 32, 33],
      y: [0, 80, 160, 10, 11, 12],
    });
  });
  it('按 5 屏幕像素选择最近目标，移动中心和边界都可对齐', () => {
    const box = { ...start, cx: 77, cy: 84 };
    expect(snapMove(start, box, targets, 1, false)).toEqual({
      box: { ...box, cx: 80, cy: 80 },
      guides: [
        { axis: 'x', value: 100 },
        { axis: 'y', value: 80 },
      ],
    });
    expect(snapMove(start, box, targets, 2, false)).toEqual({ box, guides: [] });
    expect(snapMove(start, box, { x: [100, 96], y: [] }, 1, false).box.cx).toBe(76);
  });
  it('移动不反向拉回起点，不偏离 Shift 方向，不让整像素平移变成半像素', () => {
    const box = { ...start, cx: 43 };
    expect(snapMove(start, box, { x: [39, 40, 43.5], y: [42] }, 1, false).box).toEqual(box);
    expect(
      snapMove(start, { ...start, cx: 79, cy: 79 }, { x: [80], y: [82] }, 1, true).box,
    ).toMatchObject({ cx: 80, cy: 80 });
  });
  it('旋转之后按真实外边缘吸附', () => {
    const rotated = { ...start, rotation: Math.PI / 4 };
    const { box } = snapMove(rotated, { ...rotated, cx: 79 }, targets, 1, false);
    expect(box.cx + 30 / Math.SQRT2).toBeCloseTo(100);
  });
  it('等比角点吸附保留对角，Alt 吸附保留中心，翻转后仍可缩放', () => {
    const opts = { shift: true, alt: false, aspect: 2 };
    const box = applyScale(start, 'se', { x: 98, y: 69 }, opts);
    const result = snapScale(start, box, 'se', opts, targets, 1);
    expect(result.box).toMatchObject({ width: 80, height: 40, cx: 60, cy: 50 });
    expect(result.guides).toEqual([{ axis: 'x', value: 100 }]);
    const flip = { ...start, width: -40 };
    const center = { ...opts, alt: true };
    const scaled = applyScale(flip, 'sw', { x: 98, y: 69 }, center);
    expect(snapScale(flip, scaled, 'sw', center, targets, 1).box).toMatchObject({
      cx: 40,
      cy: 40,
      width: -120,
      height: 60,
    });
  });
  it('旋转后的边点沿自身方向吸附，不移动对边', () => {
    const rotated = { ...start, rotation: Math.PI / 4 };
    const opts = { shift: false, alt: false, aspect: 2 };
    const box = applyScale(rotated, 'e', { x: 98, y: 98 }, opts);
    const result = snapScale(rotated, box, 'e', opts, targets, 1);
    expect(handlePoint(result.box, 'e').x).toBeCloseTo(100);
    expect(handlePoint(result.box, 'w').y).toBeCloseTo(handlePoint(rotated, 'w').y);
    expect(result.box.height).toBe(20);
  });
  it('选区预览和提交位置一致，方向键不受吸附影响，撤销还原选区', () => {
    const doc = documentForSnap();
    const selection = Selection.fromRect(200, 160, { x: 20, y: 30, width: 40, height: 20 });
    doc.setSelection(selection);
    const ctx = toolContext(doc),
      manager = new ToolManager();
    ctx.viewport.setZoomPercent(100);
    manager.beginTransform(ctx);
    const at = (x: number, y: number) => pointer(x, y, { screen: ctx.viewport.toScreen({ x, y }) });
    manager.pointerDown(1, at(40, 40), ctx);
    manager.pointerMove(1, at(98, 78), ctx);
    expect(manager.transformMode?.box).toMatchObject({ cx: 100, cy: 80 });
    manager.pointerUp(1, at(98, 78), ctx);
    manager.keyDown({ code: 'ArrowRight' } as KeyboardEvent, ctx);
    manager.commitMode(ctx);
    expect(doc.selection?.bounds).toEqual({ x: 81, y: 70, width: 40, height: 20 });
    doc.undo();
    expect(doc.selection).toBe(selection);
  });
  it('只在常用角度附近轻微吸附', () => {
    const deg = Math.PI / 180;
    expect(snapAngle(44 * deg)).toBeCloseTo(45 * deg);
    expect(snapAngle(-91 * deg)).toBeCloseTo(-90 * deg);
    expect(snapAngle(42 * deg)).toBe(42 * deg);
  });
});
