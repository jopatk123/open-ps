import { expect } from '@playwright/test';
import { penCursors, preciseCursor } from '../../src/tools/cursors';
import { createDocument, setZoom } from './helpers';
import { test } from './releaseServer';

test('钢笔提示跟随落点和修饰键，精确模式跨工具保留', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 300, height: 300 });
  await setZoom(page, 100);
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.keyboard.press('p');
  await page.mouse.move(x - 80, y);
  await expect(host).toHaveCSS('cursor', penCursors.start);
  await page.mouse.click(x - 80, y);
  await page.mouse.move(x + 80, y);
  await expect(host).toHaveCSS('cursor', penCursors.draw);
  await page.mouse.click(x + 80, y);
  await page.mouse.click(x, y + 80);
  await page.mouse.move(x, y);
  await expect(host).toHaveCSS('cursor', penCursors.insert);
  await expect(page.getByText('单击在线段上插入锚点', { exact: true })).toBeVisible();
  await page.mouse.move(x - 80, y);
  await expect(host).toHaveCSS('cursor', penCursors.close);
  await page.keyboard.down('Alt');
  await expect(host).toHaveCSS('cursor', penCursors.convert);
  await page.keyboard.up('Alt');
  await expect(host).toHaveCSS('cursor', penCursors.close);
  await page.keyboard.press('CapsLock');
  await expect(host).toHaveCSS('cursor', preciseCursor);
  await page.keyboard.press('b');
  await expect(host).toHaveCSS('cursor', preciseCursor);
  await page.keyboard.press('CapsLock');
  await expect(host).toHaveCSS('cursor', 'none');
});

test('选区运算随键盘变化，拖动中保留起手模式', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 300, height: 300 });
  const host = page.getByRole('region', { name: '画布' });
  await page.keyboard.press('m');
  await host.hover();
  const current = () => host.evaluate((el) => getComputedStyle(el).cursor);
  await expect(host).toHaveCSS('cursor', 'crosshair');
  await page.keyboard.down('Shift');
  await expect(host).toHaveCSS('cursor', /^url/);
  const add = await current();
  await page.keyboard.down('Alt');
  await expect(host).not.toHaveCSS('cursor', add);
  const intersect = await current();
  await page.keyboard.up('Shift');
  await expect(host).not.toHaveCSS('cursor', intersect);
  const subtract = await current();
  expect(subtract).not.toBe(add);
  await page.mouse.down();
  await page.keyboard.up('Alt');
  await expect(host).toHaveCSS('cursor', subtract);
  await page.mouse.up();
  await expect(host).toHaveCSS('cursor', 'crosshair');
});

test('精确模式下 Alt 右键调笔刷，按下和松开时立即切换光标', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 300, height: 300 });
  const host = page.getByRole('region', { name: '画布' });
  await page.keyboard.press('b');
  await host.hover();
  await page.keyboard.press('CapsLock');
  await page.keyboard.down('Alt');
  await expect(host).toHaveCSS('cursor', preciseCursor);
  await page.mouse.down({ button: 'right' });
  await expect(host).toHaveCSS('cursor', 'none');
  await page.mouse.up({ button: 'right' });
  await expect(host).toHaveCSS('cursor', preciseCursor);
  await page.keyboard.up('Alt');
});
