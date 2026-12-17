// @vitest-environment node
import { expect, it } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { RGBA_WHITE } from '../../src/lib/color';
import { ToolManager } from '../../src/tools/ToolManager';
import {
  eyedropperCursor,
  preciseCursor,
  rotateCursor,
  sampleCursor,
} from '../../src/tools/cursors';
import { toolContext } from './toolContext';

function setup() {
  const doc = createDocument({
    name: 'test',
    width: 40,
    height: 40,
    baseLayerName: '背景',
    nextLayerNumber: 1,
    fill: RGBA_WHITE,
  });
  const ctx = toolContext(doc, { hover: { x: 15, y: 15 } });
  const manager = new ToolManager();
  return { doc, ctx, manager };
}

it('锁定层禁止绘制与移动，保留取样和抓手', () => {
  const { doc, ctx, manager } = setup();
  doc.activeLayer!.locked = true;
  ctx.options.move.autoSelect = true;
  for (const id of ['move', 'fill', 'brush', 'eraser', 'clone'] as const) {
    manager.setActive(id, ctx);
    expect(manager.cursor(ctx)).toBe('not-allowed');
    expect(manager.cursor({ ...ctx, spaceDown: true })).toBe('grab');
  }
  expect(manager.cursor({ ...ctx, altDown: true })).toBe(sampleCursor);
  manager.setActive('brush', ctx);
  expect(manager.cursor({ ...ctx, altDown: true })).toBe(eyedropperCursor);
  doc.activeLayer!.locked = false;
  expect(manager.cursor(ctx)).toBe('none');
  expect(manager.cursor({ ...ctx, precise: true })).toBe(preciseCursor);
});
it('选区工具按选项和按键预告四种运算', () => {
  const { ctx, manager } = setup();
  const icons = new Set<string>();
  for (const id of ['marquee', 'lasso', 'magicWand'] as const) {
    manager.setActive(id, ctx);
    const add = manager.cursor({ ...ctx, shiftDown: true });
    icons.add(manager.cursor(ctx));
    icons.add(add);
    icons.add(manager.cursor({ ...ctx, altDown: true }));
    icons.add(manager.cursor({ ...ctx, altDown: true, shiftDown: true }));
    ctx.options[id].mode = 'add';
    expect(manager.cursor(ctx)).toBe(add);
  }
  expect(icons.size).toBe(12);
});
it('旋转光标按相对中心位置选择八个方向', () => {
  const dirs = Array.from({ length: 8 }, (_, i) =>
    rotateCursor(Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)),
  );
  expect(new Set(dirs).size).toBe(8);
});
