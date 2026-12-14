import { expect } from '@playwright/test';
import { test } from './releaseServer';
import { createDocument, setZoom } from './helpers';

test('选框、遮罩、魔棒拖动与多边形套索', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 300, height: 300 });
  await setZoom(page, 100);
  const host = page.locator('.canvas-host');
  const box = (await host.boundingBox())!;
  const x = Math.floor(box.x + box.width / 2),
    y = Math.floor(box.y + box.height / 2);
  const mask = page.getByRole('checkbox', { name: /遮罩预览/ });
  await host.click();
  await page.keyboard.press('m');
  await page.getByLabel('选框样式').selectOption('fixed');
  await page.mouse.click(x, y);
  await expect(page.locator('.status-bar .hint')).toContainText('100 × 100');
  await page.keyboard.press('q');
  await expect(mask).toBeChecked();
  await expect
    .poll(() =>
      page.locator('canvas.overlay').evaluate((el: HTMLCanvasElement) => {
        const g = el.getContext('2d')!;
        return [-25, 25].map(
          (d) => g.getImageData(el.width / 2 + d, el.height / 2 + d, 1, 1).data[3],
        );
      }),
    )
    .toEqual([128, 0]);
  await page.keyboard.press('q');
  await page.keyboard.press('w');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 22, y);
  await page.mouse.up();
  await expect(page.locator('.options-bar input[type=text]').first()).toHaveValue('54');
  await expect(page.locator('.status-bar .hint')).toContainText('300 × 300');
  await page.keyboard.press('l');
  await page.getByLabel('套索类型').selectOption({ label: '多边形套索' });
  await page.mouse.click(x, y);
  await page.mouse.click(x + 40, y);
  await page.mouse.click(x + 40, y + 40);
  await page.mouse.click(x, y + 40);
  await page.keyboard.press('Enter');
  await expect(page.locator('.status-bar .hint')).toContainText('40 × 40');
});
