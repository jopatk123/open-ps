import { expect } from '@playwright/test';
import { setPickerColor } from './helpers';
import { test } from './releaseServer';

test('发布包的智能填充可取消、成功后一步撤销和重做', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: '新建…' }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('120');
  await dialog.locator('#new-height').fill('100');
  await dialog.getByRole('button', { name: '确定' }).click();
  await setPickerColor(page, '000000');
  const zoom = page.getByRole('textbox', { name: '缩放比例' });
  await zoom.fill('100');
  await zoom.press('Enter');

  const editMenu = page.getByRole('menuitem', { name: '编辑', exact: true });
  const fill = page.getByRole('menuitem', { name: /智能填充/ });
  await editMenu.click();
  await expect(fill).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const center = () =>
    host.locator('canvas.screen').evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d')!;
      return ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[0];
    });
  await page.keyboard.press('b');
  await page.mouse.click(x, y);
  await expect.poll(center).toBe(0);
  await page.keyboard.press('m');
  await page.mouse.move(x - 15, y - 15);
  await page.mouse.down();
  await page.mouse.move(x + 15, y + 15);
  await page.mouse.up();

  const workerScript = '**/caf.worker-*.js';
  let releaseRoute!: () => void;
  const canceledRoute = new Promise<void>((resolve) => {
    releaseRoute = resolve;
  });
  await page.route(
    workerScript,
    async (route) => {
      await canceledRoute;
      await route.abort();
    },
    { times: 1 },
  );
  const request = page.waitForRequest((event) => /\/caf\.worker-[^/]+\.js$/.test(event.url()));
  await page.keyboard.press('Shift+F5');
  await request;
  const progress = page.getByRole('region', { name: '智能填充' });
  try {
    await expect(progress.getByRole('progressbar')).toBeVisible();
    await page.mouse.move(x, y);
    await page.mouse.wheel(30, 0);
    await expect.poll(center).toBe(255);
    await page.mouse.wheel(-30, 0);
    await expect.poll(center).toBe(0);
    await progress.getByRole('button', { name: '取消' }).click();
  } finally {
    releaseRoute();
  }
  await expect(progress).toBeHidden();
  expect(await center()).toBe(0);
  await editMenu.click();
  await expect(page.getByRole('menuitem', { name: /撤销 选择/ })).toBeVisible();
  await fill.click();
  await expect.poll(center).toBe(255);
  await expect(progress).toBeHidden();

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(center).toBe(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(center).toBe(255);

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(center).toBe(0);
  await page.keyboard.press('Shift+Backspace');
  await expect.poll(center).toBe(255);

  await page.keyboard.press('w');
  await page.mouse.click(x, y);
  await page.keyboard.press('Shift+F5');
  await expect(page.getByRole('status')).toHaveText('附近没有足够的可用像素，请缩小选区后重试。');
  expect(await center()).toBe(255);
});
