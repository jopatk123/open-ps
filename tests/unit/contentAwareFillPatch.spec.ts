// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { prepareContentAwareFill } from '../../src/app/contentAwareFill';
import { runContentAwareFill } from '../../src/caf/client';
import { Layer } from '../../src/document/Layer';
import { Selection } from '../../src/document/Selection';
import { RGBA_WHITE } from '../../src/lib/color';

vi.mock('../../src/caf/client', () => ({ runContentAwareFill: vi.fn() }));

it('智能填充覆盖低于 50% 的软选区，并保留未选中的像素作为样本', async () => {
  const layer = new Layer({ name: '测试', width: 2, height: 1, fill: RGBA_WHITE });
  const selection = Selection.fromMask(2, 1, Uint8Array.of(64, 0));
  const fill = vi.mocked(runContentAwareFill);
  fill.mockResolvedValueOnce(Uint8ClampedArray.of(0, 0, 0, 255, 255, 255, 255, 255));

  const patch = await prepareContentAwareFill(
    layer,
    selection,
    new AbortController().signal,
    vi.fn(),
  );

  expect(fill.mock.calls[0]?.[0].mask).toEqual(Uint8Array.of(1, 0));
  expect(patch).toMatchObject({
    rect: { x: 0, y: 0, width: 1, height: 1 },
    after: { data: Uint8ClampedArray.of(191, 191, 191, 255) },
  });
});
it('新图层只写入选中区域并用透明度表示羽化', async () => {
  const layer = new Layer({ name: '原图', width: 4, height: 1, fill: RGBA_WHITE });
  const selection = Selection.fromMask(4, 1, Uint8Array.of(64, 0, 255, 0));
  vi.mocked(runContentAwareFill).mockResolvedValueOnce(new Uint8ClampedArray(16).fill(255));
  const patch = await prepareContentAwareFill(
    layer,
    selection,
    new AbortController().signal,
    vi.fn(),
    { newLayer: true },
  );
  expect(patch).toMatchObject({
    after: { data: Uint8ClampedArray.of(255, 255, 255, 64, 0, 0, 0, 0, 255, 255, 255, 255) },
  });
});
