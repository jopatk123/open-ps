import { readFile } from 'node:fs/promises';
import { expect, type Response } from '@playwright/test';
import { buildSolidPdf } from '../fixtures/pdf/solidPdf';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

test('颜色加深与颜色减淡正确导出半透明叠加像素', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const opacity = panel.getByRole('textbox', { name: '不透明度' });
  const fillLayer = async (hex: string, percent: string) => {
    await page.getByRole('button', { name: '拾色器' }).click();
    const picker = page.getByRole('dialog', { name: '拾色器' });
    await picker.getByLabel('#', { exact: true }).fill(hex);
    await picker.getByRole('button', { name: '确定' }).click();
    await page.getByRole('region', { name: '画布' }).focus();
    await page.keyboard.press('Alt+Backspace');
    await opacity.fill(percent);
    await opacity.press('Enter');
  };
  await fillLayer('b44b79', '67');
  await panel.getByRole('button', { name: '创建新图层' }).click();
  await fillLayer('3fd168', '70');

  const blend = panel.getByRole('combobox', { name: '混合模式' });
  const menubar = page.getByRole('menubar');
  const expected = { 'color-burn': [56, 89, 54, 230], 'color-dodge': [181, 203, 160, 230] };
  for (const [mode, rgba] of Object.entries(expected)) {
    await blend.selectOption(mode);
    await menubar.getByRole('menuitem', { name: '文件', exact: true }).click();
    await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /导出/ }).click();
    const dialog = page.getByRole('dialog', { name: '导出（另存为）' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: '确定' }).click(),
    ]);
    const bytes = await readFile(await download.path());
    const pixel = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    }, bytes.toString('base64'));
    const maxDelta = Math.max(...rgba.map((value, i) => Math.abs(value - pixel[i]!)));
    expect(maxDelta, `${mode} 导出像素 ${pixel.join(', ')}`).toBeLessThanOrEqual(3);
  }
});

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
    if (/pdfjs|pdf\.worker|importPdf-/i.test(url.pathname)) {
      startupErrors.push(`首屏请求了 PDF 资源：${url.href}`);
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
  expect(startupAssets.size, '应加载到首屏脚本或样式').toBeGreaterThan(0);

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

for (const redStamp of [false, true]) {
  test(`打开 PDF 并按默认 150 PPI 栅格化${redStamp ? '印章批注' : '正文'}`, async ({
    page,
    releaseUrl,
  }) => {
    await page.addInitScript(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        if (this.name === '色块.pdf') {
          const root = document.documentElement;
          root.dataset.pdfReads = String(Number(root.dataset.pdfReads ?? 0) + 1);
        }
        return read.call(this);
      };
    });
    const pdf = Buffer.from(
      buildSolidPdf([{ widthPt: 72, heightPt: 72, rgb: [220, 40, 40], redStamp }]),
    );
    await page.goto(releaseUrl.href);
    await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
    await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /打开/ }).click();
    const open = page.getByRole('dialog', { name: '打开' });
    const chooserPromise = page.waitForEvent('filechooser');
    await open.getByRole('button', { name: '选择文件…', exact: true }).click();
    await (
      await chooserPromise
    ).setFiles({
      name: '色块.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    const importPdf = page.getByRole('dialog', { name: '导入 PDF' });
    await expect(importPdf).toBeVisible();
    await expect(importPdf.getByText(/150 × 150 像素/)).toBeVisible();
    await importPdf.getByRole('button', { name: '确定' }).click();
    await expect(page.getByRole('tab')).toHaveText(/色块 @ .+% \(背景, RGB\/8\)/);
    await expect(page.getByText('150 × 150 像素')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-pdf-reads', '1');
    const canvas = page.getByRole('region', { name: '画布' }).locator('canvas.screen');
    await expect
      .poll(() =>
        canvas.evaluate((el: HTMLCanvasElement) =>
          Array.from(
            el
              .getContext('2d')!
              .getImageData(Math.floor(el.width / 2), Math.floor(el.height / 2), 1, 1).data,
          ),
        ),
      )
      .toEqual(redStamp ? [255, 0, 0, 255] : [220, 40, 40, 255]);
  });
}

test('Toy 不提供 mjs 文件时仍可拖入 PDF', async ({ page, releaseUrl }) => {
  await page.route('**/*.mjs', (route) => route.fulfill({ status: 404 }));
  await page.goto(releaseUrl.href);
  await expect(page.getByRole('menubar')).toBeVisible();
  await page.locator('body').drop({
    files: {
      name: '拖入.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(buildSolidPdf([{ widthPt: 72, heightPt: 72, rgb: [0, 0, 0] }])),
    },
  });
  await page
    .getByRole('dialog', { name: '导入 PDF' })
    .getByRole('button', { name: '确定' })
    .click({ timeout: 5000 });
  await expect(page.getByRole('tab')).toHaveText(/^拖入 @/);
});

test('PDF Worker 缺失时提示组件加载失败', async ({ page, releaseUrl }) => {
  await page.route('**/pdf.worker.*', (route) => route.fulfill({ status: 404 }));
  await page.goto(releaseUrl.href);
  await expect(page.getByRole('menubar')).toBeVisible();
  await page.locator('body').drop({
    files: {
      name: '拖入.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(buildSolidPdf([{ widthPt: 72, heightPt: 72, rgb: [0, 0, 0] }])),
    },
  });
  await expect(page.getByText(/PDF 组件加载失败/)).toBeVisible();
});
