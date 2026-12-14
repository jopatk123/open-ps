import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { createDocument, embedFrame } from './helpers';
import { test } from './releaseServer';

test('保存并打开分层工程，保留图层名称', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 48, height: 32 });
  await page.getByRole('button', { name: '创建新图层' }).click();
  await expect(page.getByRole('tab')).toHaveText(/\*$/);

  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page
    .getByRole('menu', { name: '文件' })
    .getByRole('menuitem', { name: /保存工程/ })
    .click();
  const exp = page.getByRole('dialog', { name: '导出（另存为）' });
  await expect(exp.locator('#export-format')).toHaveValue('ops');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    exp.getByRole('button', { name: '确定' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.ops$/);
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 4).toString('ascii')).toBe('PK\x03\x04');
  await expect(page.getByRole('tab')).not.toHaveText(/\*$/);

  await page.getByRole('tab').getByRole('button', { name: '关闭' }).click();
  await expect(page.getByRole('tab')).toHaveCount(0);

  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /打开/ }).click();
  const open = page.getByRole('dialog', { name: '打开' });
  const chooserPromise = page.waitForEvent('filechooser');
  await open.getByRole('button', { name: '选择文件…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: '海报.ops',
    mimeType: 'application/zip',
    buffer: bytes,
  });
  await expect(page.getByRole('tab')).toHaveText(/海报 @ .+% \(图层 1, RGB\/8\)/);
  const layers = page.getByRole('listbox', { name: '图层' });
  await expect(layers.getByRole('option')).toHaveText(['图层 1', '背景']);
});

async function flushDrafts(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function draftNames(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('open-ps-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const request = db.transaction('drafts').objectStore('drafts').getAll();
        request.onsuccess = () => resolve(request.result.map((record) => record.name).sort());
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  });
}

test('连续刷新可恢复同一草稿，放弃后删除', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 24, height: 16 });
  await page.getByRole('button', { name: '创建新图层' }).click();
  await expect(page.getByRole('tab')).toHaveText(/\*$/);
  await flushDrafts(page);
  await expect.poll(() => draftNames(page)).toEqual(['未命名-1']);

  for (let i = 0; i < 2; i++) {
    await page.reload();
    const confirm = page.getByRole('dialog', { name: '恢复草稿' });
    await confirm.getByRole('button', { name: '确定' }).click();
    await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ .+% \(图层 1, RGB\/8\)\*/);
    await expect.poll(() => draftNames(page)).toEqual(['未命名-1']);
  }

  await page.getByRole('tab').getByRole('button', { name: '关闭' }).click();
  await page
    .getByRole('dialog', { name: '关闭', exact: true })
    .getByRole('button', { name: '直接关闭' })
    .click();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect.poll(() => draftNames(page)).toEqual([]);
});

test('Esc 与关闭按钮保留草稿，显式丢弃才删除', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 24, height: 16 });
  await page.getByRole('button', { name: '创建新图层' }).click();
  await expect(page.getByRole('tab')).toHaveText(/\*$/);
  await flushDrafts(page);
  await expect.poll(() => draftNames(page)).toEqual(['未命名-1']);

  const confirm = page.getByRole('dialog', { name: '恢复草稿' });
  for (const dismiss of [
    () => page.keyboard.press('Escape'),
    () => confirm.getByRole('button', { name: '关闭', exact: true }).click(),
    () => confirm.getByRole('button', { name: '取消', exact: true }).click(),
  ]) {
    await page.reload();
    await expect(confirm).toBeVisible();
    await dismiss();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect.poll(() => draftNames(page)).toEqual(['未命名-1']);
  }

  await page.reload();
  await confirm.getByRole('button', { name: '丢弃草稿' }).click();
  await expect(confirm).toBeHidden();
  await expect.poll(() => draftNames(page)).toEqual([]);
  await page.reload();
  await expect(confirm).toBeHidden();
});

test('IndexedDB 只保留最近三份草稿', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  for (let i = 1; i <= 4; i++) {
    await createDocument(page, { width: 8, height: 8 });
    await page.getByRole('button', { name: '创建新图层' }).click();
  }
  await flushDrafts(page);
  await expect.poll(() => draftNames(page)).toEqual(['未命名-2', '未命名-3', '未命名-4']);
});

test('受限 iframe 保存工程可右键另存为', async ({ page, releaseUrl }) => {
  const frame = await embedFrame(page, releaseUrl);
  await createDocument(frame, { width: 16, height: 16 });
  await frame.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await frame
    .getByRole('menu', { name: '文件' })
    .getByRole('menuitem', { name: /保存工程/ })
    .click();
  const dialog = frame.getByRole('dialog', { name: '导出（另存为）' });
  await dialog.getByRole('button', { name: '确定' }).click();
  const link = dialog.getByRole('link', { name: '下载工程' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('download', /\.ops$/);
  await dialog.getByRole('button', { name: '已保存', exact: true }).click();
  await expect(dialog).toBeHidden();
});
