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
