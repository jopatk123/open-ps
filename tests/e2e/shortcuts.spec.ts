import { expect } from '@playwright/test';
import { createDocument, embedFrame, setZoom } from './helpers';
import { test } from './releaseServer';

test('菜单快捷键打开对应对话框，并阻止浏览器保留键以外的默认行为', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 120, height: 80 });
  await setZoom(page, 100);
  const canvas = page.getByLabel('画布');
  await canvas.click();

  await page.keyboard.press('ControlOrMeta+Alt+n');
  await expect(page.getByRole('dialog', { name: '新建' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+o');
  await expect(page.getByRole('dialog', { name: '打开' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByRole('dialog', { name: '导出（另存为）' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+Shift+s');
  await expect(page.getByRole('dialog', { name: '导出（另存为）' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+Alt+c');
  await expect(page.getByRole('dialog', { name: '画布大小' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+Alt+i');
  await expect(page.getByRole('dialog', { name: '图像大小' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+j');
  await expect(page.getByRole('listbox', { name: '图层' }).getByRole('option')).toHaveText([
    '背景 副本',
    '背景',
  ]);

  await page.keyboard.press('ControlOrMeta+Alt+Shift+n');
  await expect(page.getByRole('listbox', { name: '图层' }).getByRole('option')).toHaveText([
    '图层 1',
    '背景 副本',
    '背景',
  ]);

  await canvas.click();
  await page.keyboard.press('ControlOrMeta+Equal');
  await expect(page.getByRole('textbox', { name: '缩放比例' })).toHaveValue('200%');
  await page.keyboard.press('ControlOrMeta+Minus');
  await expect(page.getByRole('textbox', { name: '缩放比例' })).toHaveValue('100%');
});

test('受限 iframe 内先点击画布后快捷键才生效', async ({ page, releaseUrl }) => {
  const frame = await embedFrame(page, releaseUrl);
  await createDocument(frame, { width: 80, height: 60 });
  const dialog = frame.getByRole('dialog', { name: '导出（另存为）' });
  await page.mouse.click(8, 8);
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeHidden();

  await frame.getByLabel('画布').click();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeVisible();
});
