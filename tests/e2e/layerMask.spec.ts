import { expect, type Page } from '@playwright/test';
import { createDocument, setPickerColor, setZoom } from './helpers';
import { test } from './releaseServer';

function sampleCenter(page: Page) {
  return page
    .getByRole('region', { name: '画布' })
    .locator('canvas.screen')
    .evaluate((el: HTMLCanvasElement) => {
      const x = Math.floor(el.width / 2);
      const y = Math.floor(el.height / 2);
      return [...el.getContext('2d')!.getImageData(x, y, 1, 1).data];
    });
}

test('从选区创建蒙版后反相隐藏画面，撤销可恢复', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);
  await setPickerColor(page, '000000');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleCenter(page)).toEqual([0, 0, 0, 255]);

  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: '面板菜单' }).click();
  await page.getByRole('menuitem', { name: '从选区创建蒙版' }).click();
  await expect(page.getByRole('button', { name: '编辑蒙版' })).toBeVisible();
  const content = page.getByRole('button', { name: '编辑图层' });
  const mask = page.getByRole('button', { name: '编辑蒙版' });
  await content.focus();
  await page.keyboard.press('Enter');
  await expect(content).toHaveAttribute('aria-pressed', 'true');
  await mask.focus();
  await page.keyboard.press('Space');
  await expect(mask).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => sampleCenter(page)).toEqual([0, 0, 0, 255]);

  await page.getByRole('button', { name: '面板菜单' }).click();
  await page.getByRole('menuitem', { name: '反相蒙版' }).click();
  await expect.poll(() => sampleCenter(page)).not.toEqual([0, 0, 0, 255]);

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sampleCenter(page)).toEqual([0, 0, 0, 255]);

  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: '隐藏', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByLabel('画布').click();
  await expect.poll(() => sampleCenter(page)).not.toEqual([0, 0, 0, 255]);
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await page.getByLabel('画布').click();
  await expect.poll(() => sampleCenter(page)).toEqual([0, 0, 0, 255]);
});
