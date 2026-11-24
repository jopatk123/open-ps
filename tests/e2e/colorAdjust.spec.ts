import { expect, type Page } from '@playwright/test';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

function sampleCenterRgb(page: Page) {
  return page
    .getByRole('region', { name: '画布' })
    .locator('canvas.screen')
    .evaluate((canvas: HTMLCanvasElement) => {
      const x = Math.floor(canvas.width / 2);
      const y = Math.floor(canvas.height / 2);
      return [...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3)];
    });
}

async function sampleCenterRed(page: Page) {
  const [red] = await sampleCenterRgb(page);
  return red;
}

async function fillRed(page: Page) {
  await page.getByRole('button', { name: '设置前景色' }).click();
  const picker = page.getByRole('dialog', { name: '拾色器（前景色）' });
  await picker.getByLabel('#', { exact: true }).fill('ff0000');
  await picker.getByRole('button', { name: '确定' }).click();
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([255, 0, 0]);
}

test('反相一步可撤销，亮度/对比度预览关闭后可还原', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 80, height: 80 });
  await setZoom(page, 100);
  const canvas = page.getByLabel('画布');
  await canvas.click();
  await expect.poll(() => sampleCenterRed(page)).toBe(255);

  await page.keyboard.press('ControlOrMeta+i');
  await expect.poll(() => sampleCenterRed(page)).toBe(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sampleCenterRed(page)).toBe(255);

  await page.getByRole('menuitem', { name: '图像', exact: true }).click();
  await page.getByRole('menuitem', { name: /亮度\/对比度/ }).click();
  const dialog = page.getByRole('dialog', { name: '亮度/对比度' });
  await dialog.locator('#filter-brightness').fill('-150');
  await expect.poll(() => sampleCenterRed(page)).toBe(0);
  await dialog.getByRole('checkbox', { name: '预览' }).uncheck();
  await expect.poll(() => sampleCenterRed(page)).toBe(255);
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => sampleCenterRed(page)).toBe(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sampleCenterRed(page)).toBe(255);
});

test('去色把红色填充变成 Rec.709 灰度', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 80, height: 80 });
  await setZoom(page, 100);
  await fillRed(page);
  await page.keyboard.press('ControlOrMeta+Shift+u');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([54, 54, 54]);
});

test('色相/饱和度可预览、取消、提交和一步撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 80, height: 80 });
  await setZoom(page, 100);
  await fillRed(page);

  const dialog = page.getByRole('dialog', { name: '色相/饱和度' });
  const hue = dialog.getByRole('spinbutton', { name: '色相(H):', exact: true });
  await page.keyboard.press('ControlOrMeta+u');
  await hue.fill('120');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([0, 255, 0]);
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect.poll(() => sampleCenterRgb(page)).toEqual([255, 0, 0]);

  await page.keyboard.press('ControlOrMeta+u');
  await hue.fill('120');
  await dialog.getByRole('button', { name: '确定', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => sampleCenterRgb(page)).toEqual([0, 255, 0]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([255, 0, 0]);
});
