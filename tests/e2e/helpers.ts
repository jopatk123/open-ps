import type { FrameLocator, Page } from '@playwright/test';

export type Shell = Pick<Page, 'getByRole' | 'locator' | 'getByLabel' | 'getByText'>;

export async function createDocument(
  shell: Shell,
  size?: { width: number; height: number },
): Promise<void> {
  await shell.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await shell.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: '新建…' }).click();
  const dialog = shell.getByRole('dialog', { name: '新建' });
  if (size) {
    await dialog.locator('#new-width').fill(String(size.width));
    await dialog.locator('#new-height').fill(String(size.height));
  }
  await dialog.getByRole('button', { name: '确定' }).click();
}

export async function setPickerColor(shell: Shell, hex: string): Promise<void> {
  await shell.getByRole('button', { name: '拾色器' }).click();
  const picker = shell.getByRole('dialog', { name: '拾色器' });
  await picker.getByLabel('#', { exact: true }).fill(hex);
  await picker.getByRole('button', { name: '确定' }).click();
}

export async function setZoom(shell: Shell, percent: number): Promise<void> {
  const zoom = shell.getByRole('textbox', { name: '缩放比例' });
  await zoom.fill(String(percent));
  await zoom.press('Enter');
}

export async function embedFrame(page: Page, releaseUrl: URL): Promise<FrameLocator> {
  const host = new URL('embed-test', releaseUrl);
  await page.route(host.href, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><body><button type="button">宿主页</button><br><iframe title="open-ps" sandbox="allow-scripts allow-same-origin" src="${releaseUrl.href}" width="1000" height="700"></iframe></body>`,
    }),
  );
  await page.goto(host.href);
  return page.frameLocator('iframe');
}

export async function flushDrafts(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

export function draftNames(page: Page): Promise<string[]> {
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
