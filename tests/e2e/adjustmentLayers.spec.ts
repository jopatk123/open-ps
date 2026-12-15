import { expect, type Page } from '@playwright/test';
import { createDocument } from './helpers';
import { test } from './releaseServer';

function sample(page: Page) {
  return page.locator('canvas.screen').evaluate((el: HTMLCanvasElement) => [
    ...el
      .getContext('2d')!
      .getImageData(el.width / 2, el.height / 2, 1, 1)
      .data.slice(0, 3),
  ]);
}
async function add(page: Page, name: string) {
  await page.getByRole('button', { name: '新建调整图层', exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}
test('调整层预览、提交、撤销、剪贴及蒙版', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 128, height: 128 });
  await add(page, '亮度/对比度');
  const slider = page.getByRole('slider', { name: '亮度', exact: true });
  await slider.evaluate((el: HTMLInputElement) => {
    el.value = '-150';
    el.dispatchEvent(new Event('input'));
  });
  await expect.poll(() => sample(page)).toEqual([0, 0, 0]);
  await slider.dispatchEvent('change');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sample(page)).toEqual([255, 255, 255]);
  await expect(slider).toHaveValue('0');
  await page.getByRole('button', { name: '创建剪贴蒙版' }).click();
  await expect(page.getByRole('button', { name: '释放剪贴蒙版' })).toBeVisible();
  await add(page, '反相');
  await expect.poll(() => sample(page)).toEqual([0, 0, 0]);
  await page.locator('.layer-row.active .thumb-btn').last().click();
  await expect(page.locator('.layer-row.active .thumb-btn').last()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('b');
  await page.getByLabel('画布').click();
  await expect.poll(() => sample(page)).toEqual([255, 255, 255]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sample(page)).toEqual([0, 0, 0]);
});
test('从顶部菜单创建曲线，控制点和通道独立编辑', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 160, height: 160 });
  await page.getByRole('menuitem', { name: '图层', exact: true }).click();
  await page.getByRole('menuitem', { name: '新建调整图层…' }).click();
  await page.getByRole('menuitem', { name: '曲线', exact: true }).click();
  const chart = page.locator('svg.chart');
  await chart.click();
  await expect(chart.locator('circle')).toHaveCount(3);
  await page.getByLabel('通道', { exact: true }).selectOption('1');
  await expect(chart.locator('circle')).toHaveCount(2);
  await page.getByLabel('曲线预设').selectOption({ label: '褪色' });
  await expect.poll(() => sample(page)).toEqual([235, 255, 255]);
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect.poll(() => sample(page)).toEqual([255, 255, 255]);
});
