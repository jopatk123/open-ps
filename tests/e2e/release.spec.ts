import { gzipSync } from 'node:zlib';
import { expect, type Response } from '@playwright/test';
import { test } from './releaseServer';

test('发布包能从子路径启动，首屏资源符合发布要求', async ({ page, releaseUrl }) => {
  const startupErrors: string[] = [];
  const startupAssets = new Map<string, Response>();
  const assetTypes = new Set<string>();

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== releaseUrl.origin || !url.pathname.startsWith(releaseUrl.pathname)) {
      startupErrors.push(`发布路径之外的请求：${url.href}`);
      await route.abort();
      return;
    }
    await route.continue();
  });
  page.on('pageerror', (error) => startupErrors.push(error.message));
  page.on('requestfailed', (request) => {
    startupErrors.push(`${request.url()}：${request.failure()?.errorText}`);
  });
  page.on('response', (response) => {
    const status = response.status();
    if (status >= 400) startupErrors.push(`${status} ${response.url()}`);
    const type = response.request().resourceType();
    if (type === 'script' || type === 'stylesheet') {
      assetTypes.add(type);
      startupAssets.set(response.url(), response);
    }
  });

  const entry = await page.goto(releaseUrl.href);
  expect(entry?.ok()).toBe(true);
  await expect(page.getByRole('menubar').getByRole('menuitem')).toHaveText([
    '文件',
    '编辑',
    '图像',
    '图层',
    '选择',
    '特效',
  ]);
  expect(startupErrors).toEqual([]);
  expect(assetTypes).toEqual(new Set(['script', 'stylesheet']));

  const sizes = await Promise.all(
    [...startupAssets.values()].map(async (response) => gzipSync(await response.body()).byteLength),
  );
  const gzipBytes = sizes.reduce((total, size) => total + size, 0);
  expect(gzipBytes, '首屏 JS 与 CSS 的 gzip 体积（字节）').toBeLessThan(300_000);
});

test('工具快捷键和新建对话框可用', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const toolbar = page.getByRole('toolbar');
  await expect(toolbar.getByRole('button', { name: '移动工具 (V)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('b');
  await expect(toolbar.getByRole('button', { name: '画笔工具 (B)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#new-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('新建文档、图层面板与撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ .+% \(背景, RGB\/8\)/);
  await expect(page.getByText('1920 × 1080 像素')).toBeVisible();
  await expect(page.getByLabel('画布')).toBeVisible();

  const zoom = page.getByRole('textbox', { name: '缩放比例' });
  await zoom.fill('200');
  await zoom.press('Enter');
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ 200% \(背景, RGB\/8\)/);
  await zoom.fill('100');
  await zoom.press('Enter');
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ 100% \(背景, RGB\/8\)/);

  const layers = page.getByRole('listbox', { name: '图层' });
  await page.getByRole('button', { name: '创建新图层' }).click();
  await expect(layers.getByRole('option')).toHaveText(['图层 1', '背景']);

  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menu', { name: '编辑' }).getByRole('menuitem', { name: /撤销/ }).click();
  await expect(layers.getByRole('option')).toHaveText(['背景']);
});

test('键盘调整滑杆可撤销，切换图层前提交旧图层的文本输入', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const menubar = page.getByRole('menubar');
  await menubar.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.getByRole('button', { name: '创建新图层' }).click();

  const panel = page.getByRole('region', { name: '图层' });
  const opacity = panel.getByRole('textbox', { name: '不透明度' });
  await panel.locator('.popup-btn').click();
  await panel.getByRole('slider', { name: '不透明度' }).press('ArrowLeft');
  await expect(opacity).toHaveValue('99%');
  await menubar.getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page
    .getByRole('menu', { name: '编辑' })
    .getByRole('menuitem', { name: '撤销 图层不透明度' })
    .click();
  await expect(opacity).toHaveValue('100%');

  await opacity.fill('45');
  await panel.getByText('背景', { exact: true }).click();
  await expect(opacity).toHaveValue('100%');
  await panel.getByText('图层 1', { exact: true }).click();
  await expect(opacity).toHaveValue('45%');
});
