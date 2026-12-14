// @vitest-environment node
import { it, expect } from 'vitest';
import { createDocument } from '../../src/document/createDocument';
import { BrushTool } from '../../src/tools/brush/BrushTool';
import { pointer, toolContext } from './toolContext';

it.skipIf(!process.env.BRUSH_BENCH)('4096px 对角线绘制、提交与撤销', () => {
  const doc = createDocument({
    name: 'bench',
    width: 4096,
    height: 4096,
    baseLayerName: '背景',
    nextLayerNumber: 1,
  });
  const ctx = toolContext(doc);
  const tool = new BrushTool();
  const times: number[] = [];
  for (let i = 0; i < 11; i++) {
    const start = performance.now();
    tool.pointerDown(pointer(0.5, 0.5), ctx);
    tool.pointerUp(pointer(4095.5, 4095.5), ctx);
    doc.undo();
    times.push(performance.now() - start);
  }
  expect(doc.history.usedBytes).toBeLessThan(5 * 1024 * 1024);
  console.info('中位耗时(ms)', times.sort((a, b) => a - b)[5], '历史字节', doc.history.usedBytes);
});
