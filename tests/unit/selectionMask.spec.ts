// @vitest-environment node
import { it, expect } from 'vitest';
import { Selection } from '../../src/document/Selection';
import { drawSelectionMask } from '../../src/canvas/overlays/selectionMask';
import { createViewState, Viewport } from '../../src/canvas/Viewport';

it('红色遮罩反映羽化权重，平移后露出的画布为未选中', () => {
  const v = new Viewport(createViewState(1), 3, 1);
  const sel = Selection.fromMask(3, 1, new Uint8Array([255, 127, 0]));
  let alpha: number[] = [];
  const g = {
    canvas: { width: 3, height: 1 },
    createImageData: () => ({ data: new Uint8ClampedArray(12) }),
    putImageData: (img: ImageData) => {
      alpha = [img.data[3]!, img.data[7]!, img.data[11]!];
    },
  } as unknown as CanvasRenderingContext2D;
  drawSelectionMask(g, sel, v);
  expect(alpha).toEqual([0, 64, 128]);
  drawSelectionMask(g, sel, v, { x: 1, y: 0 });
  expect(alpha).toEqual([128, 0, 64]);
});
