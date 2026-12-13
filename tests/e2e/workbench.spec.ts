import { expect } from '@playwright/test';
import { test } from './releaseServer';
import { createDocument, setPickerColor, setZoom } from './helpers';

test('小窗口新图层填充、按住对比、重采样与保存工程后关闭', async ({ page, releaseUrl }) => {
  await page.setViewportSize({ width: 1100, height: 680 });
  await page.goto(releaseUrl.href);
  await expect(page.getByRole('button', { name: '打开文件' })).toBeVisible();
  await createDocument(page, { width: 160, height: 160 });
  await setZoom(page, 100);
  await expect(page.locator('.panel-dock')).toBeInViewport({ ratio: 0.99 });
  await setPickerColor(page, '000000');
  const canvas = page.locator('canvas.screen');
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const pixel = () =>
    canvas.evaluate(
      (c: HTMLCanvasElement) =>
        c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1)
          .data[0],
    );
  await page.keyboard.press('b');
  await page.mouse.click(x, y);
  await expect.poll(pixel).toBe(0);
  await page.keyboard.press('m');
  await page.mouse.move(x - 20, y - 20);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 20);
  await page.mouse.up();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('填充到新图层').click();
  await expect(button('重新生成')).toBeVisible();
  await expect.poll(pixel).toBe(255);
  await button('按住看原图').hover();
  await page.mouse.down();
  await expect.poll(pixel).toBe(0);
  await page.mouse.up();
  await expect.poll(pixel).toBe(255);
  await button('重新生成').click();
  await page.locator('.history-toggle').click();
  await expect(page.locator('.history-list button').last()).toContainText('重新生成');
  await page.getByRole('tab').getByRole('button').click();
  await button('保存工程').click();
  await expect(page.locator('#export-format')).toHaveValue('ops');
  await button('确定').click();
  await expect(page.getByRole('tab')).toHaveCount(0);
});
test('拖入单图置入为新层，取消变换后可撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 160, height: 160 });
  await page.locator('.canvas-host').evaluate(async (el) => {
    const c = document.createElement('canvas');
    c.width = c.height = 10;
    c.getContext('2d')!.fillRect(0, 0, 10, 10);
    const blob = await new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b!)));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([blob], '素材.png', { type: 'image/png' }));
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }),
    );
  });
  await expect(page.getByRole('tab')).toContainText('素材');
  await page.keyboard.press('Escape');
  await page.locator('.history-toggle').click();
  await page.locator('.history-list button').first().click();
  await expect(page.getByRole('tab')).toContainText('背景');
});
test('横向滚动工具栏不会裁掉画笔滑杆', async ({ page, releaseUrl }) => {
  await page.setViewportSize({ width: 760, height: 550 });
  await page.goto(releaseUrl.href);
  await page.keyboard.press('b');
  await page.locator('.options-bar .popup-btn').first().click();
  const slider = page.locator('.options-bar input[type=range]');
  await expect(slider).toBeInViewport({ ratio: 1 });
  await slider.click();
});
