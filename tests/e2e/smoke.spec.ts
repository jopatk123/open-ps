import { expect } from '@playwright/test';
import { createDocument } from './helpers';
import { test } from './releaseServer';

test('发布包冒烟：菜单、新建文档与工具切换', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await expect(page.getByRole('menubar').getByRole('menuitem')).toHaveText([
    '文件',
    '编辑',
    '图像',
    '图层',
    '选择',
    '特效',
  ]);

  await createDocument(page, { width: 80, height: 60 });
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ .+% \(背景, RGB\/8\)/);
  await expect(page.getByText('80 × 60 像素')).toBeVisible();

  await page.keyboard.press('b');
  await expect(
    page.getByRole('toolbar').getByRole('button', { name: '画笔工具 (B)' }),
  ).toHaveAttribute('aria-pressed', 'true');
});
