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

async function setForeground(page: Page, hex: string) {
  await page.getByRole('button', { name: '设置前景色' }).click();
  const picker = page.getByRole('dialog', { name: '拾色器（前景色）' });
  await picker.getByLabel('#', { exact: true }).fill(hex);
  await picker.getByRole('button', { name: '确定' }).click();
}

test('依赖下方画面的向下合并会提示盖印，盖印后可一步撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);

  await setForeground(page, '646464');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([100, 100, 100]);

  const create = page.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  await setForeground(page, 'c8c8c8');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  const panel = page.getByRole('region', { name: '图层' });
  await panel.getByRole('combobox', { name: '混合模式' }).selectOption('multiply');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([78, 78, 78]);

  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);

  const layerMenu = page.getByRole('menubar').getByRole('menuitem', { name: '图层', exact: true });
  await layerMenu.click();
  await page
    .getByRole('menu', { name: '图层' })
    .getByRole('menuitem', { name: /向下合并/ })
    .click();
  const confirm = page.getByRole('dialog', { name: '无法向下合并' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '取消' }).click();
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual([78, 78, 78]);

  await layerMenu.click();
  await page
    .getByRole('menu', { name: '图层' })
    .getByRole('menuitem', { name: /向下合并/ })
    .click();
  await confirm.getByRole('button', { name: '盖印可见图层' }).click();
  await expect(layers).toHaveText(['图层 3', '图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual([78, 78, 78]);

  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menuitem', { name: '撤销 盖印可见图层' }).click();
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual([78, 78, 78]);

  await page.getByLabel('画布').click();
  await page.keyboard.press('Shift+Alt+ControlOrMeta+KeyE');
  await expect(layers).toHaveText(['图层 3', '图层 2', '图层 1', '背景']);
});
