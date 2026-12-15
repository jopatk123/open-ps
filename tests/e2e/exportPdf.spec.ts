import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { createDocument, embedFrame, setPickerColor } from './helpers';
import { test } from './releaseServer';

test('导出 PDF 时品质越低文件越小', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 160, height: 120 });
  await setPickerColor(page, '000000');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  await page.keyboard.press('b');
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20, { steps: 12 });
  await page.mouse.up();

  const fileMenu = page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true });
  const exportItem = page
    .getByRole('menu', { name: '文件' })
    .getByRole('menuitem', { name: /导出/ });
  const exp = page.getByRole('dialog', { name: '导出（另存为）' });
  const sizes: number[] = [];
  for (const quality of ['90', '20']) {
    await fileMenu.click();
    await exportItem.click();
    await exp.locator('#export-format').selectOption('pdf');
    await exp.locator('#export-quality').fill(quality);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 5000 }),
      exp.getByRole('button', { name: '确定' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('%PDF');
    sizes.push(bytes.length);
  }
  expect(sizes[1]!).toBeLessThan(sizes[0]!);
});

test('受限 iframe 导出 PDF 可右键另存为，确认保存后保留分层未保存标记', async ({
  page,
  releaseUrl,
}) => {
  const frame = await embedFrame(page, releaseUrl);
  const fileMenu = frame.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true });
  const exportItem = frame
    .getByRole('menu', { name: '文件' })
    .getByRole('menuitem', { name: /导出/ });
  const dialog = frame.getByRole('dialog', { name: '导出（另存为）' });
  const tab = frame.getByRole('tab');

  await createDocument(frame, { width: 160, height: 120 });
  await frame.getByRole('button', { name: '创建新图层' }).click();
  await expect(tab).toHaveText(/\*$/);

  await fileMenu.click();
  await exportItem.click();
  await dialog.locator('#export-name').fill('.pdf');
  await dialog.locator('#export-format').selectOption('pdf');
  await dialog.getByRole('button', { name: '确定' }).click();
  const link = dialog.getByRole('link', { name: '下载 PDF' });
  await expect(link).toBeVisible();
  const allowsContextMenu = await link.evaluate((element) =>
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
  );
  expect(allowsContextMenu).toBe(true);
  await expect(link).toHaveAttribute('download', 'export.pdf');
  await expect(dialog.getByRole('img', { name: '导出预览' })).toHaveCount(0);
  await link.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(tab).toHaveText(/\*$/);
  await dialog.getByRole('button', { name: '已保存', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(tab).toHaveText(/\*$/);
});
