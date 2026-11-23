import { expect } from '@playwright/test';
import { createDocument, embedFrame, setZoom } from './helpers';
import { test } from './releaseServer';

test('菜单快捷键打开对应对话框，并阻止浏览器保留键以外的默认行为', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 120, height: 80 });
  await setZoom(page, 100);
  const canvas = page.getByLabel('画布');
  const root = page.locator('html');
  await root.evaluate((element) => {
    window.addEventListener('keydown', (event) => {
      element.setAttribute('data-last-keydown', `${event.code}:${event.defaultPrevented}`);
    });
  });

  async function press(shortcut: string, code: string, prevented = true) {
    await root.evaluate((element) => element.removeAttribute('data-last-keydown'));
    await page.keyboard.press(`ControlOrMeta+${shortcut}`);
    await expect(root).toHaveAttribute('data-last-keydown', `${code}:${prevented}`);
  }

  await canvas.click();
  await press('n', 'KeyN', false);
  await press('Shift+n', 'KeyN', false);
  await press('t', 'KeyT', false);
  await expect(page.getByRole('dialog')).toBeHidden();
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['背景']);
  const applyTransform = page.locator('[data-transform="commit"]');
  await expect(applyTransform).toBeHidden();

  await press('Alt+n', 'KeyN');
  await expect(page.getByRole('dialog', { name: '新建' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('o', 'KeyO');
  await expect(page.getByRole('dialog', { name: '打开' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('s', 'KeyS');
  await expect(page.getByRole('dialog', { name: '导出（另存为）' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Shift+s', 'KeyS');
  await expect(page.getByRole('dialog', { name: '导出（另存为）' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Alt+c', 'KeyC');
  await expect(page.getByRole('dialog', { name: '画布大小' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Alt+i', 'KeyI');
  await expect(page.getByRole('dialog', { name: '图像大小' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('j', 'KeyJ');
  await expect(layers).toHaveText(['背景 副本', '背景']);

  await canvas.click();
  await press('a', 'KeyA');
  await page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true }).click();
  await expect(
    page.getByRole('menu', { name: '选择' }).getByRole('menuitem', { name: /取消选择/ }),
  ).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('c', 'KeyC');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(layers).toHaveText(['图层 1', '背景 副本', '背景']);

  await press('Alt+Shift+n', 'KeyN');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景 副本', '背景']);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('toolbar', { name: '工具' })).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('toolbar', { name: '工具' })).toBeVisible();

  await canvas.click();
  await press('Alt+t', 'KeyT');
  await expect(applyTransform).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Equal', 'Equal');
  await expect(page.getByRole('textbox', { name: '缩放比例' })).toHaveValue('200%');
  await press('Minus', 'Minus');
  await expect(page.getByRole('textbox', { name: '缩放比例' })).toHaveValue('100%');
});

test('受限 iframe 失去焦点后，点击画布可恢复快捷键', async ({ page, releaseUrl }) => {
  const frame = await embedFrame(page, releaseUrl);
  await createDocument(frame, { width: 80, height: 60 });
  const dialog = frame.getByRole('dialog', { name: '导出（另存为）' });
  const hostButton = page.getByRole('button', { name: '宿主页' });
  await hostButton.click();
  await expect(hostButton).toBeFocused();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeHidden();

  await frame.getByLabel('画布').click();
  await expect(frame.getByLabel('画布')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeVisible();
});
