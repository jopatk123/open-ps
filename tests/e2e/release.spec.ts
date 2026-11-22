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
