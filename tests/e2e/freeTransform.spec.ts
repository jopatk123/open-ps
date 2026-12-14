import { expect } from '@playwright/test';
import { createDocument } from './helpers';
import { test } from './releaseServer';

test('自由变换参数、画布和右键菜单同步，双击提交后一步撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 100 });
  const host = page.getByRole('region', { name: '画布' });
  const rect = (await host.boundingBox())!;
  const x = Math.round(rect.x + rect.width / 2),
    y = Math.round(rect.y + rect.height / 2);
  const bar = page.locator('.transform-options');
  const field = (name: string) => bar.getByRole('textbox', { name });
  const edit = page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true });
  await edit.click();
  await page.getByRole('menuitem', { name: /^自由变换/ }).click();
  await field('变换宽度').fill('50');
  await expect(field('变换高度')).toHaveValue('50');
  await bar.getByRole('button', { name: /切换宽高单位/ }).click();
  await expect(field('变换宽度')).toHaveValue('100');
  await field('旋转角度').fill('-12.5');
  await host.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '顺时针旋转 90°', exact: true }).click();
  await expect(field('旋转角度')).toHaveValue('77.5');
  await bar.getByRole('button', { name: '重置变换' }).click();
  await expect(field('旋转角度')).toHaveValue('0');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 10);
  await page.mouse.up();
  await expect(field('中心 X')).toHaveValue('120');
  await page.keyboard.press('Shift+ArrowUp');
  await expect(field('中心 Y')).toHaveValue('50');
  await page.mouse.dblclick(x + 20, y);
  await expect(bar).toBeHidden();
  await edit.click();
  await page.getByRole('menuitem', { name: '撤销 自由变换' }).click();
  await edit.click();
  await page.getByRole('menuitem', { name: /^自由变换/ }).click();
  await expect(field('中心 X')).toHaveValue('100');
  await field('变换宽度').fill('64px');
  await expect(field('变换高度')).toHaveValue('32');
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
});

test('自由变换记忆比例开关，非法数值不会被 Enter 提交', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 100 });
  const bar = page.locator('.transform-options');
  const link = bar.getByRole('button', { name: '锁定宽高比' });
  const width = bar.getByRole('textbox', { name: '变换宽度' });
  const begin = async () => {
    await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
    await page.getByRole('menuitem', { name: /^自由变换/ }).click();
  };
  await begin();
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  await link.click();
  await width.fill('0');
  await width.press('Enter');
  await expect(width).toHaveAttribute('aria-invalid', 'true');
  await width.fill('50%');
  await expect(bar.getByRole('textbox', { name: '变换高度' })).toHaveValue('100');
  await width.press('Enter');
  await expect(bar).toBeHidden();
  await begin();
  await expect(link).toHaveAttribute('aria-pressed', 'false');
  await bar.getByRole('button', { name: /切换宽高单位/ }).click();
  await expect(width).toHaveValue('100');
});

test('自由变换拖动显示参考线，按下 Ctrl 即时解除，松手清除参考线', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 200, height: 160 });
  const host = page.getByRole('region', { name: '画布' });
  const rect = (await host.boundingBox())!;
  const x = Math.round(rect.x + rect.width / 2),
    y = Math.round(rect.y + rect.height / 2);
  const bar = page.locator('.transform-options');
  const center = bar.getByRole('textbox', { name: '中心 X' });
  const hasGuide = () =>
    host.locator('canvas.overlay').evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === 255 && data[i + 1] === 36 && data[i + 2] === 189 && data[i + 3] === 255)
          return true;
      return false;
    });
  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menuitem', { name: /^自由变换/ }).click();
  await center.fill('130');
  await page.mouse.move(x + 30, y);
  await page.mouse.down();
  await page.mouse.move(x + 3, y + 12);
  await expect(center).toHaveValue('100');
  await expect.poll(hasGuide).toBe(true);
  await page.keyboard.down('Control');
  await expect(center).toHaveValue('103');
  await expect.poll(hasGuide).toBe(false);
  await page.keyboard.up('Control');
  await expect(center).toHaveValue('100');
  await page.mouse.up();
  await expect.poll(hasGuide).toBe(false);
  const snap = bar.getByRole('checkbox', { name: '吸附' });
  await snap.uncheck();
  await center.fill('130');
  await page.mouse.move(x + 30, y + 12);
  await page.mouse.down();
  await page.mouse.move(x + 3, y + 12);
  await page.mouse.up();
  await expect(center).toHaveValue('103');
});
