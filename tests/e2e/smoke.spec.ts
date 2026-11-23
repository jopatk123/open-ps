import { gzipSync } from 'node:zlib';
import { expect, type Response } from '@playwright/test';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

test('触控板捏合从第一次小幅变化起连续缩放', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 120, height: 80 });
  await setZoom(page, 100);
  const host = page.getByRole('region', { name: '画布' });
  const zoom = page.getByRole('textbox', { name: '缩放比例' });
  const startAllowed = await host.evaluate((el) =>
    el.dispatchEvent(new Event('gesturestart', { cancelable: true })),
  );
  expect(startAllowed).toBe(false);

  const change = (scale: number) =>
    host.evaluate((el, scale) => {
      const rect = el.getBoundingClientRect();
      const event = Object.assign(new Event('gesturechange', { cancelable: true }), {
        scale,
        clientX: rect.x + rect.width / 2,
        clientY: rect.y + rect.height / 2,
      });
      return el.dispatchEvent(event);
    }, scale);
  expect(await change(1.02)).toBe(false);
  await expect(zoom).toHaveValue('102%');
  await host.dispatchEvent('wheel', { ctrlKey: true, deltaY: -100, cancelable: true });
  await expect(zoom).toHaveValue('102%');
  expect(await change(0.98)).toBe(false);
  await expect(zoom).toHaveValue('98%');
  await host.dispatchEvent('gestureend');
  await host.dispatchEvent('wheel', { ctrlKey: true, deltaY: -100, cancelable: true });
  await expect(zoom).toHaveValue('100%');
});

test('发布包从子路径启动，首屏资源、新建文档和工具快捷键可用', async ({ page, releaseUrl }) => {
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

  const indexHtml = await page.evaluate(async () => {
    const res = await fetch('index.html');
    if (!res.ok) throw new Error(`index.html：HTTP ${res.status}`);
    return (await res.arrayBuffer()).byteLength;
  });
  expect(indexHtml, 'Toy 入口 index.html 未压缩体积').toBeLessThanOrEqual(1_048_576);

  await createDocument(page, { width: 80, height: 60 });
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ .+% \(背景, RGB\/8\)/);
  await expect(page.getByText('80 × 60 像素')).toBeVisible();

  await page.keyboard.press('b');
  await expect(
    page.getByRole('toolbar').getByRole('button', { name: '画笔工具 (B)' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(startupErrors).toEqual([]);
});
