import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { createDocument, setPickerColor, setZoom } from './helpers';
import { test } from './releaseServer';

test('主流程：绘画、选区填充、裁剪、文字后导出 PNG', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 200 });
  await setZoom(page, 100);

  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const white = [255, 255, 255, 255];
  const black = [0, 0, 0, 255];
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

  await setPickerColor(page, '000000');
  await page.keyboard.press('b');
  await expect.poll(pixel).toEqual(white);
  await page.mouse.click(x, y);
  await expect.poll(pixel).toEqual(black);

  await page.keyboard.press('m');
  await page.mouse.move(x - 30, y - 30);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 30);
  await page.mouse.up();
  await page.keyboard.press('Delete');
  await expect.poll(pixel).not.toEqual(black);
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(pixel).toEqual(black);

  await page.keyboard.press('c');
  await page.mouse.move(x - 50, y - 50);
  await page.mouse.down();
  await page.mouse.move(x + 50, y + 50);
  await page.mouse.up();
  await expect(host).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('100 × 100 像素', { exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+0');
  await setZoom(page, 100);

  await page.keyboard.press('t');
  await page.mouse.click(x - 40, y - 46);
  const editor = page.getByLabel('文字编辑');
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await page.keyboard.type('主流程');
  await expect(editor).toHaveValue('主流程');
  await editor.press('ControlOrMeta+Enter');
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
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const image = await page.evaluate(async (base64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return {
      size: [canvas.width, canvas.height],
      filled: Array.from(ctx.getImageData(70, 50, 1, 1).data),
      outside: Array.from(ctx.getImageData(95, 95, 1, 1).data),
      hasText: ctx.getImageData(0, 0, 100, 19).data.some((value, i) => i % 4 === 0 && value < 255),
    };
  }, bytes.toString('base64'));
  expect(image).toEqual({ size: [100, 100], filled: black, outside: white, hasText: true });
});
