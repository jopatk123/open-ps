import { expect, type Locator, type Page } from '@playwright/test';
import { createDocument, setPickerColor, setZoom } from './helpers';
import { test } from './releaseServer';

async function center(locator: Locator) {
  const box = (await locator.boundingBox())!;
  return { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2) };
}

function sampleAroundCenter(canvas: Locator, { x, y }: { x: number; y: number }) {
  return canvas.evaluate(
    (el: HTMLCanvasElement, offset) => {
      const dpr = el.width / el.getBoundingClientRect().width;
      const pixel = el
        .getContext('2d')!
        .getImageData(
          Math.floor(el.width / 2 + offset.x * dpr),
          Math.floor(el.height / 2 + offset.y * dpr),
          1,
          1,
        );
      return [...pixel.data.slice(0, 3)];
    },
    { x, y },
  );
}

async function whiteDocumentCenter(canvas: Locator, documentScreenWidth: number) {
  const measure = () =>
    canvas.evaluate((el: HTMLCanvasElement) => {
      const { width, height } = el;
      const box = el.getBoundingClientRect();
      const ctx = el.getContext('2d')!;
      const row = ctx.getImageData(0, Math.floor(height / 2), width, 1).data;
      const column = ctx.getImageData(Math.floor(width / 2), 0, 1, height).data;
      const whiteRange = (data: Uint8ClampedArray) => {
        let first = -1;
        let last = -1;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] !== 255) continue;
          if (first < 0) first = i / 4;
          last = i / 4;
        }
        return { center: (first + last + 1) / 2, span: last - first + 1 };
      };
      const x = whiteRange(row);
      const y = whiteRange(column);
      return {
        x: Math.round(box.x + (x.center * box.width) / width),
        y: Math.round(box.y + (y.center * box.height) / height),
        span: [
          Math.round((x.span * box.width) / width),
          Math.round((y.span * box.height) / height),
        ],
      };
    });
  await expect
    .poll(async () =>
      Math.max(...(await measure()).span.map((span) => Math.abs(span - documentScreenWidth))),
    )
    .toBeLessThanOrEqual(1);
  return measure();
}

async function pressAndMove(
  page: Page,
  start: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
}

test('跨标签拖拽保留抓取位置，实时预览，在目标活动层上方一步放置', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const size = { width: 80, height: 80 };
  await createDocument(page, size);
  await setZoom(page, 50);
  const add = page.getByRole('button', { name: '创建新图层' });
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await add.click();
  await layers.last().click();
  await createDocument(page, size);
  await createDocument(page, size);
  await add.click();
  await setZoom(page, 200);
  const host = page.getByRole('region', { name: '画布' });
  const canvas = host.locator('.screen');
  const start = await whiteDocumentCenter(canvas, 160);
  await setPickerColor(page, '000000');
  await host.focus();
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('v');

  const tabs = page.getByRole('tab');
  const target = tabs.first();
  const bypass = tabs.nth(1);
  const source = tabs.last();
  await pressAndMove(page, { x: start.x - 20, y: start.y - 10 }, await center(bypass));
  await expect(bypass).toHaveAttribute('data-layer-drag-hover', '');
  expect(await source.getAttribute('aria-selected')).toBe('true');
  const destinationTab = await center(target);
  await page.mouse.move(destinationTab.x, destinationTab.y);
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await expect(bypass).toHaveAttribute('aria-selected', 'false');
  await expect(layers).toHaveText(['图层 1', '背景']);
  const targetCenter = await whiteDocumentCenter(canvas, 40);
  const point = { x: targetCenter.x + 8, y: targetCenter.y + 5 };
  const middle = await center(host);
  const sample = { x: point.x - middle.x, y: point.y - middle.y };
  await page.mouse.move(point.x, point.y);
  await expect(host).toHaveClass(/layer-drop-ready/);
  await expect.poll(() => sampleAroundCenter(canvas, sample)).toEqual([0, 0, 0]);
  await page.mouse.up();

  await expect(target).toHaveAttribute('aria-selected', 'true');
  await expect(layers).toHaveText(['图层 1', '图层 1', '背景']);
  await expect(layers.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'X:' })).toHaveValue('26');
  // 栅格化的画布边缘在 Firefox 可能相差一个屏幕像素（目标缩放 50%）。
  const y = Number(await page.getByRole('textbox', { name: 'Y:' }).inputValue());
  expect(Math.abs(y - 15)).toBeLessThanOrEqual(2);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['图层 1', '背景']);
  await expect.poll(() => sampleAroundCenter(canvas, sample)).toEqual([255, 255, 255]);
  await source.click();
  await expect(page.getByRole('textbox', { name: 'X:' })).toHaveValue('0');
  await expect(page.getByRole('textbox', { name: 'Y:' })).toHaveValue('0');
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect.poll(() => sampleAroundCenter(canvas, { x: 0, y: 0 })).toEqual([255, 255, 255]);
});

test('不同尺寸的导入图片在松手时先丢失捕获仍能放置并撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.evaluate(async () => {
    const dataTransfer = new DataTransfer();
    for (const [name, width, height, color] of [
      ['目标', 1179, 2556, '#fff'],
      ['来源', 1170, 1640, '#000'],
    ] as const) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d')!;
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!)));
      dataTransfer.items.add(new File([blob], `${name}.png`, { type: 'image/png' }));
    }
    window.dispatchEvent(new DragEvent('drop', { cancelable: true, dataTransfer }));
  });
  const source = page.getByRole('tab', { name: /^来源 @ / });
  const target = page.getByRole('tab', { name: /^目标 @ / });
  await expect(source).toHaveAttribute('aria-selected', 'true');
  const host = page.getByRole('region', { name: '画布' });
  await host.evaluate((el) => {
    el.addEventListener(
      'gotpointercapture',
      (event) => {
        el.setAttribute('data-pointer-id', String((event as PointerEvent).pointerId));
      },
      { once: true },
    );
  });
  const canvas = host.locator('.screen');
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  const middle = await center(host);
  await pressAndMove(page, middle, await center(target));
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(middle.x + 12, middle.y + 21, { steps: 20 });
  await expect(host).toHaveClass(/layer-drop-ready/);
  await expect.poll(() => sampleAroundCenter(canvas, { x: 0, y: 0 })).toEqual([0, 0, 0]);
  // 释放捕获后直接松手，浏览器可在 pointerup 前派发 lostpointercapture。
  await host.evaluate((el) => el.releasePointerCapture(Number(el.getAttribute('data-pointer-id'))));
  await page.mouse.up();
  await expect(layers).toHaveText(['背景', '背景']);
  await expect.poll(() => sampleAroundCenter(canvas, { x: 0, y: 0 })).toEqual([0, 0, 0]);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['背景']);
  await expect.poll(() => sampleAroundCenter(canvas, { x: 0, y: 0 })).toEqual([255, 255, 255]);
});

test('松手后可立即把副本从当前画布拖到另一个标签', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const size = { width: 80, height: 80 };
  await createDocument(page, size);
  await createDocument(page, size);
  await createDocument(page, size);
  const host = page.getByRole('region', { name: '画布' });
  const tabs = page.getByRole('tab');
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  const middle = await center(host);
  await page.getByRole('checkbox', { name: '自动选择' }).check();

  // 先从刚收到副本的画布继续拖，再点回最初的来源重拖。
  for (const [index, source] of [
    [1, undefined],
    [0, undefined],
    [0, 2],
  ] as const) {
    if (source !== undefined) await tabs.nth(source).click();
    const target = tabs.nth(index);
    await pressAndMove(page, middle, { x: middle.x + 8, y: middle.y + 8 });
    const tab = await center(target);
    await page.mouse.move(tab.x, tab.y, { steps: 5 });
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await page.mouse.move(middle.x + 5, middle.y + 5, { steps: 5 });
    await expect(host).toHaveClass(/layer-drop-ready/);
    await page.mouse.up();
  }
  await expect(layers).toHaveText(['背景', '背景', '背景']);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['背景', '背景']);
  await tabs.nth(1).click();
  await expect(layers).toHaveText(['背景', '背景']);
});

test('快速跨标签拖拽可在标签直接松手，也可立刻进入目标画布放置', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const size = { width: 80, height: 80 };
  await createDocument(page, size);
  await createDocument(page, size);
  await createDocument(page, size);
  const host = page.getByRole('region', { name: '画布' });
  const middle = await center(host);
  const tabs = page.getByRole('tab');
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  const x = page.getByRole('textbox', { name: 'X:' });
  await x.fill('12');
  await x.press('Enter');
  const time = Date.now();
  await page.clock.install({ time });
  await page.clock.pauseAt(time + 1000);

  const first = tabs.nth(1);
  const strip = (await page.getByRole('tablist').boundingBox())!;
  const firstTab = await center(first);
  await pressAndMove(page, middle, firstTab);
  await page.mouse.move(strip.x + strip.width - 8, firstTab.y);
  await page.mouse.up();
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await expect(x).toHaveValue('12');

  await pressAndMove(page, middle, await center(first));
  await page.mouse.up();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(layers).toHaveText(['背景', '背景']);
  await expect(x).toHaveValue('12');

  const second = tabs.first();
  await pressAndMove(page, middle, await center(second));
  await page.mouse.move(middle.x + 10, middle.y);
  await expect(host).toHaveClass(/layer-drop-ready/);
  await page.mouse.up();
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await expect(layers).toHaveText(['背景', '背景']);
  await expect(x).toHaveValue('22');
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['背景']);
});

test('经过标签后在工具栏松手会取消放置，也可以随后重新拖放', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const size = { width: 80, height: 80 };
  await createDocument(page, size);
  await createDocument(page, size);
  const tabs = page.getByRole('tab');
  const target = tabs.first();
  const host = page.getByRole('region', { name: '画布' });
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  const x = page.getByRole('textbox', { name: 'X:' });
  const y = page.getByRole('textbox', { name: 'Y:' });
  const middle = await center(host);
  const tab = await center(target);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  await pressAndMove(page, middle, { x: middle.x + 10, y: middle.y + 10 });
  await page.mouse.move(tab.x, tab.y);
  await page.mouse.move(tab.x - 10, tab.y - 25);
  await page.mouse.up();
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await expect(x).toHaveValue('0');
  await expect(y).toHaveValue('0');

  await pressAndMove(page, middle, tab);
  await page.mouse.up();
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await expect(layers).toHaveText(['背景', '背景']);
});

test('在标签下沿短暂停留后仍能拖入目标画布', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const size = { width: 80, height: 80 };
  await createDocument(page, size);
  await createDocument(page, size);
  const tabs = page.getByRole('tab');
  const target = tabs.first();
  const host = page.getByRole('region', { name: '画布' });
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  const middle = await center(host);
  const tab = await center(target);
  const strip = (await page.getByRole('tablist').boundingBox())!;
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  await pressAndMove(page, middle, tab);
  await page.mouse.move(tab.x, strip.y + strip.height - 1);
  await page.clock.runFor(500);
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(middle.x + 5, middle.y);
  await expect(host).toHaveClass(/layer-drop-ready/);
  await page.mouse.up();
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await expect(layers).toHaveText(['背景', '背景']);
});

test('同一次拖拽可切换多个目标，按住 Shift 松手保留同尺寸文档的坐标', async ({
  page,
  releaseUrl,
}) => {
  await page.goto(releaseUrl.href);
  const size = { width: 80, height: 80 };
  await createDocument(page, size);
  await createDocument(page, size);
  await createDocument(page, size);
  const tabs = page.getByRole('tab');
  const host = page.getByRole('region', { name: '画布' });
  const firstTarget = tabs.nth(1);
  const finalTarget = tabs.first();
  await page.getByRole('button', { name: '创建新图层' }).click();
  await page.getByRole('checkbox', { name: '自动选择' }).uncheck();
  const x = page.getByRole('textbox', { name: 'X:' });
  await x.fill('12');
  await x.press('Enter');
  const drop = await center(host);
  await pressAndMove(page, drop, await center(firstTarget));
  await expect(firstTarget).toHaveAttribute('aria-selected', 'true');
  const secondTab = await center(finalTarget);
  await page.mouse.move(secondTab.x, secondTab.y);
  await expect(finalTarget).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(drop.x + 5, drop.y + 10);
  await expect(host).toHaveClass(/layer-drop-ready/);
  await page.keyboard.down('Shift');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(x).toHaveValue('12');
  await expect(page.getByRole('textbox', { name: 'Y:' })).toHaveValue('0');
  await firstTarget.click();
  await expect(page.getByRole('listbox', { name: '图层' }).getByRole('option')).toHaveText([
    '背景',
  ]);
});

for (const cancelWith of ['标签栏空白处松手', 'Escape', '丢失捕获']) {
  test(`跨标签拖拽在${cancelWith}时丢弃预览，两份文档都不写入历史`, async ({
    page,
    releaseUrl,
  }) => {
    await page.goto(releaseUrl.href);
    await createDocument(page, { width: 80, height: 80 });
    await createDocument(page, { width: 80, height: 80 });
    const host = page.getByRole('region', { name: '画布' });
    await host.evaluate((el) => {
      el.addEventListener(
        'gotpointercapture',
        (event) => {
          el.setAttribute('data-pointer-id', String((event as PointerEvent).pointerId));
        },
        { once: true },
      );
    });
    const target = page.getByRole('tab').first();
    const source = page.getByRole('tab').last();
    const middle = await center(host);
    const tab = await center(target);
    await pressAndMove(page, middle, { x: middle.x + 15, y: middle.y + 15 });
    await page.mouse.move(tab.x, tab.y);
    await expect(target).toHaveAttribute('aria-selected', 'true');

    if (cancelWith === '标签栏空白处松手') {
      const box = (await page.getByRole('tablist').boundingBox())!;
      await page.mouse.move(box.x + box.width - 8, tab.y);
    } else {
      await page.mouse.move(middle.x, middle.y);
      await expect(host).toHaveClass(/layer-drop-ready/);
      if (cancelWith === 'Escape') await page.keyboard.press('Escape');
      else {
        await host.evaluate((el) =>
          el.releasePointerCapture(Number(el.getAttribute('data-pointer-id'))),
        );
        await page.mouse.move(middle.x + 2, middle.y + 2);
      }
    }
    await page.mouse.up();
    await expect(host).not.toHaveClass(/layer-drop-ready/);
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('listbox', { name: '图层' }).getByRole('option')).toHaveText([
      '背景',
    ]);
    await source.click();
    await expect(page.getByRole('textbox', { name: 'X:' })).toHaveValue('0');
    await expect(page.getByRole('textbox', { name: 'Y:' })).toHaveValue('0');
  });
}
