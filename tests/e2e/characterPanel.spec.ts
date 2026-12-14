import { expect } from '@playwright/test';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

test('字符面板可调排版，一步撤销，点击面板不结束编辑', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 120 });
  await setZoom(page, 100);

  await page.keyboard.press('t');
  const panel = page.getByRole('region', { name: '字符' });
  await expect(panel).toBeVisible();

  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  await page.mouse.click(box.x + 40, box.y + 40);
  const editor = page.getByLabel('文字编辑');
  await expect(editor).toBeVisible();
  await page.keyboard.type('A');
  await panel.getByRole('button', { name: '仿粗体' }).click();
  await expect(editor).toBeVisible();
  await editor.press('ControlOrMeta+Enter');
  await expect(editor).toBeHidden();

  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['A', '背景']);
  await expect(panel.getByRole('button', { name: '仿粗体' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await panel.getByRole('button', { name: '下划线' }).click();
  await expect(panel.getByRole('button', { name: '下划线' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('ControlOrMeta+z');
  await expect(panel.getByRole('button', { name: '下划线' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(panel.getByRole('button', { name: '仿粗体' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await layers.filter({ hasText: '背景' }).click();
  await layers.filter({ hasText: 'A' }).click();
  await expect(panel.getByRole('button', { name: '仿粗体' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('工具栏拾色与文字改色分别生效，文字改色可撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 120 });
  await setZoom(page, 100);
  await page.keyboard.press('t');
  const host = page.getByRole('region', { name: '画布' });
  await host.click({ position: { x: 40, y: 40 } });
  const editor = page.getByLabel('文字编辑');
  await editor.fill('A');
  await editor.press('ControlOrMeta+Enter');
  await expect(editor).toBeHidden();

  const foreground = page.getByRole('button', { name: '拾色器' });
  const panel = page.getByRole('region', { name: '字符' });
  const textColor = panel.getByRole('button', { name: '颜色', exact: true });
  const picker = page.getByRole('dialog', { name: '拾色器' });
  const hex = picker.getByLabel('#', { exact: true });
  const confirm = picker.getByRole('button', { name: '确定' });

  await foreground.click();
  await hex.fill('00ff00');
  await confirm.click();
  await expect(foreground).toHaveCSS('background-color', 'rgb(0, 255, 0)');
  await panel.getByRole('button', { name: '仿粗体' }).click();

  await textColor.click();
  await expect(hex).toHaveValue('FFFFFF');
  await hex.fill('ff0000');
  await confirm.click();
  await expect(foreground).toHaveCSS('background-color', 'rgb(255, 0, 0)');
  await textColor.click();
  await expect(hex).toHaveValue('FF0000');
  await picker.getByRole('button', { name: '取消' }).click();

  await page.keyboard.press('ControlOrMeta+z');
  await expect(foreground).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(panel.getByRole('button', { name: '仿粗体' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('首次点击文字即可拖选，双击缩略图可以重新编辑', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 400, height: 240 });
  await setZoom(page, 100);
  await page.keyboard.press('t');
  const host = await page.getByRole('region', { name: '画布' }).boundingBox();
  const x = host!.x + 100,
    y = host!.y + 100;
  await page.mouse.click(x, y);
  const editor = page.getByLabel('文字编辑');
  await editor.fill('Hello World');
  await editor.press('ControlOrMeta+Enter');
  await page.mouse.move(x + 1, y + 10);
  await page.mouse.down();
  await expect(editor).toBeFocused();
  await page.mouse.move(x + 44, y + 10, { steps: 4 });
  await page.mouse.up();
  const selection = await editor.evaluate((el: HTMLTextAreaElement) => [
    el.selectionStart,
    el.selectionEnd,
  ]);
  expect(selection[0]).toBe(0);
  expect(selection[1]).toBeGreaterThan(0);
  await editor.press('Escape');
  await page.keyboard.press('v');
  await page.locator('.text-thumb').dblclick();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('Hello World');
});
