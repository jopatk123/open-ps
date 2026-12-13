import { expect } from '@playwright/test';
import { createDocument, setPickerColor, setZoom } from './helpers';
import { test } from './releaseServer';

test('拾色器预览、恢复、通道微调与收藏持久化', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const fg = page.getByRole('button', { name: '拾色器' });
  const picker = page.getByRole('dialog', { name: '拾色器' });
  const hex = picker.getByLabel('#', { exact: true });
  const red = picker.getByLabel('红色');
  await fg.click();
  await hex.fill('badvalue');
  await expect(picker.getByText('确定')).toBeDisabled();
  await picker
    .getByRole('group', { name: '常用颜色' })
    .getByRole('button', { name: '#000000' })
    .click();
  await expect(hex).toHaveValue('000000');
  await red.fill('100');
  await expect(hex).toHaveValue('640000');
  await red.press('ArrowUp');
  await red.press('Shift+ArrowDown');
  await expect(red).toHaveValue('91');
  const label = await picker.getByText('R:', { exact: true }).boundingBox();
  await page.mouse.move(label!.x + 5, label!.y + 5);
  await page.mouse.down();
  await page.mouse.move(label!.x + 14, label!.y + 5);
  await page.mouse.up();
  await expect(red).toHaveValue('100');
  await picker.getByRole('button', { name: '恢复当前颜色' }).click();
  await expect(hex).toHaveValue('FFFFFF');
  await hex.focus();
  await hex.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'rgb(255, 102, 0)');
    // Firefox 构造 ClipboardEvent 时会丢弃传入的数据。
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    el.dispatchEvent(event);
  });
  await expect(hex).toHaveValue('FF6600');
  await picker.getByRole('button', { name: '收藏颜色' }).click();
  await page.keyboard.press('Escape');
  await expect(fg).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await setPickerColor(page, '#abc');
  await page.reload();
  await fg.click();
  const recent = picker.getByRole('group', { name: '最近使用' }).getByRole('button');
  await expect(recent).toHaveCount(1);
  await recent.click();
  await expect(hex).toHaveValue('AABBCC');
  await picker
    .getByRole('group', { name: '我的收藏' })
    .getByRole('button', { name: '#FF6600' })
    .click();
  await expect(hex).toHaveValue('FF6600');
  await picker.getByRole('button', { name: '取消收藏' }).click();
  await expect(picker.getByRole('group', { name: '我的收藏' }).getByRole('button')).toHaveCount(0);
});

test('弹窗从缩放后的画布取样，取消不修改颜色和最近记录', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 800, height: 600 });
  await setZoom(page, 150);
  await setPickerColor(page, '123abc');
  const canvas = (await page.getByRole('region', { name: '画布' }).boundingBox())!;
  const x = canvas.x + 100,
    y = canvas.y + canvas.height / 2;
  await page.keyboard.press('b');
  await page.mouse.click(x + 70, y);
  const fg = page.getByRole('button', { name: '拾色器' });
  await fg.click();
  const picker = page.getByRole('dialog', { name: '拾色器' });
  const hex = picker.getByLabel('#', { exact: true });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(hex).toHaveValue('FFFFFF');
  await page.mouse.move(x + 70, y);
  await expect(hex).toHaveValue('123ABC');
  await page.mouse.move(x, y);
  await page.mouse.up();
  await expect(hex).toHaveValue('FFFFFF');
  await page.keyboard.press('Escape');
  await expect(fg).toHaveCSS('background-color', 'rgb(18, 58, 188)');
  await fg.click();
  await expect(picker.getByRole('group', { name: '最近使用' }).getByRole('button')).toHaveCount(1);
});

test('从字符面板打开拾色器，在画布上取色保留文字草稿', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 1000, height: 700 });
  await setZoom(page, 100);
  await page.keyboard.press('t');
  const box = (await page.getByRole('region', { name: '画布' }).boundingBox())!;
  await page.mouse.click(box.x + 80, box.y + 100);
  const editor = page.getByLabel('文字编辑');
  await editor.fill('draft');
  await page
    .getByRole('region', { name: '字符' })
    .getByRole('button', { name: '颜色', exact: true })
    .click();
  await page.mouse.click(box.x + 100, box.y + 200);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveValue('draft');
});

test('复制规范化的大写 HEX，并保留相邻像素的调色精度', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
      },
    }),
  );
  await page.getByRole('button', { name: '拾色器' }).click();
  const picker = page.getByRole('dialog', { name: '拾色器' });
  const hex = picker.getByLabel('#', { exact: true });
  await hex.fill('abc');
  await picker.getByRole('button', { name: '复制', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', '#AABBCC');
  await hex.fill('ff0000');
  const field = (await picker.locator('.field').boundingBox())!;
  await page.mouse.click(field.x + 150, field.y + 3);
  // 8 位 RGB 有时会把相邻位置量化为同色，标记应仍能逐像素移动。
  const marker = picker.locator('.field-marker');
  const first = (await marker.boundingBox())!;
  await page.mouse.click(field.x + 151, field.y + 3);
  const second = (await marker.boundingBox())!;
  expect(second.x - first.x).toBeCloseTo(1, 1);
});
