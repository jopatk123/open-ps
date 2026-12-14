import { expect } from '@playwright/test';
import { createDocument } from './helpers';
import { test } from './releaseServer';

test('画笔右键预设、数字键和独立橡皮擦偏好', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 320, height: 240 });
  await page.keyboard.press('b');
  const host = page.getByRole('region', { name: '画布' });
  const open = () => host.click({ button: 'right' });
  const panel = page.locator('.brush-popup');
  const flow = panel.getByRole('slider', { name: '流量' });
  await open();
  await panel.getByRole('button', { name: '喷枪' }).click();
  await expect(flow).toHaveValue('8');
  const png = await panel
    .locator('canvas')
    .evaluate((c: HTMLCanvasElement) => c.toDataURL().split(',')[1]!);
  await panel.locator('input[type=file]').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(panel.getByRole('button', { name: '移除笔尖' })).toBeVisible();
  await panel.getByRole('checkbox', { name: '橡皮擦独立记忆' }).check();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Digit4');
  await page.keyboard.press('Digit5');
  await page.keyboard.press('e');
  await open();
  await expect(flow).toHaveValue('100');
  await page.keyboard.press('Escape');
  await page.reload();
  await createDocument(page, { width: 320, height: 240 });
  await page.keyboard.press('b');
  await open();
  await expect(flow).toHaveValue('40');
  await expect(panel.getByRole('slider', { name: '不透明度' })).toHaveValue('50');
  await expect(panel.getByRole('checkbox', { name: '喷枪' })).toBeChecked();
  await panel.getByRole('button', { name: '移除笔尖' }).click();
});
