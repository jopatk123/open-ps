import { expect } from '@playwright/test';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

test('钢笔拖出曲线、跨工具续编、撤销重做、创建蒙版并重新编辑', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 300, height: 300 });
  await setZoom(page, 100);
  await page.keyboard.press('p');
  const box = (await page.getByLabel('画布').boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const make = page.getByRole('button', { name: '建立选区', exact: true });
  await page.mouse.click(x - 80, y);
  await page.mouse.move(x + 80, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 100, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('b');
  await page.keyboard.press('p');
  await page.mouse.click(x, y + 100);
  await expect(make).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(make).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(make).toBeEnabled();
  await page.mouse.click(x - 80, y);
  await page.mouse.move(x - 40, y + 50);
  await page.mouse.click(x - 40, y + 50);
  await page.keyboard.press('Delete');
  await expect(make).toBeEnabled();
  await page.getByRole('button', { name: '创建蒙版', exact: true }).click();
  await expect(page.getByRole('button', { name: '编辑蒙版' })).toBeVisible();
  await page.getByRole('button', { name: '编辑路径' }).click();
  await expect(make).toBeEnabled();
  await make.click();
  await expect(page.getByRole('button', { name: '编辑路径' })).toBeVisible();
});
