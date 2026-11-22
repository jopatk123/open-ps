import { expect } from '@playwright/test';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

test('主流程：绘画、选区填充、裁剪、文字后导出 PNG', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 200 });
  await setZoom(page, 100);

  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const pixel = () =>
    host
      .locator('canvas.screen')
      .evaluate((canvas: HTMLCanvasElement) =>
        Array.from(
          canvas
            .getContext('2d')!
            .getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data,
        ),
      );

  await page.keyboard.press('b');
  await page.mouse.click(x, y);
  await expect.poll(pixel).toEqual([0, 0, 0, 255]);

  await page.keyboard.press('m');
  await page.mouse.move(x - 30, y - 30);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 30);
  await page.mouse.up();
  await page.keyboard.press('Delete');
  await expect.poll(pixel).not.toEqual([0, 0, 0, 255]);
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(pixel).toEqual([0, 0, 0, 255]);

  await page.keyboard.press('c');
  await page.mouse.move(x - 50, y - 50);
  await page.mouse.down();
  await page.mouse.move(x + 50, y + 50);
  await page.mouse.up();
  await host.click();
  await page.keyboard.press('Enter');
  await expect(page.getByText('200 × 200 像素')).toBeHidden();

  await page.keyboard.press('t');
  await page.mouse.click(x, y);
  const editor = page.getByLabel('文字编辑');
  await expect(editor).toBeVisible();
  await editor.fill('主流程');
  await editor.press('Control+Enter');
  await expect(page.getByRole('listbox', { name: '图层' }).getByRole('option')).toHaveText([
    '主流程',
    '背景',
  ]);

  await page.keyboard.press('ControlOrMeta+s');
  const exp = page.getByRole('dialog', { name: '导出（另存为）' });
  await expect(exp).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    exp.getByRole('button', { name: '确定' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
});
