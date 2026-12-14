// @vitest-environment node
import { it, expect } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { LassoTool } from '../../src/tools/lasso/LassoTool';
import { pointer, toolContext } from './toolContext';

function setup() {
  const doc = createDocument({
    name: 't',
    width: 40,
    height: 40,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  return { doc, ctx: toolContext(doc), tool: new LassoTool() };
}
it('自由套索使用合并采样点，松手一步提交，取消保留旧选区', () => {
  const { doc, ctx, tool } = setup();
  tool.pointerDown(pointer(1, 1), ctx);
  tool.pointerMove(pointer(20, 20, { coalesced: [{ x: 20, y: 1 }] }), ctx);
  tool.pointerUp(pointer(1, 20), ctx);
  expect(doc.selection?.bounds).toEqual({ x: 1, y: 1, width: 19, height: 19 });
  tool.pointerDown(pointer(1, 1), ctx);
  tool.pointerCancel(ctx);
  expect(doc.history.undoCount).toBe(1);
});
it('多边形支持撤点、回到起点闭合，首点决定减选', () => {
  const { doc, ctx, tool } = setup();
  ctx.viewport.state.zoom = 1;
  ctx.options.lasso.polygon = true;
  const key = (code: string) => tool.keyDown({ code } as KeyboardEvent, ctx);
  const click = (x: number, y: number, alt = false) =>
    tool.pointerDown(pointer(x, y, { alt }), ctx);
  click(1, 1);
  click(30, 1);
  click(38, 38);
  key('Backspace');
  click(30, 30);
  click(1, 30);
  click(1, 1);
  expect(doc.selection?.contains(15, 15)).toBe(true);
  click(5, 5, true);
  click(25, 5);
  click(25, 25);
  click(5, 25);
  key('Enter');
  expect(doc.selection?.contains(15, 15)).toBe(false);
  expect(doc.selection?.contains(2, 2)).toBe(true);
  click(1, 1);
  key('Escape');
  expect(doc.history.undoCount).toBe(2);
});
