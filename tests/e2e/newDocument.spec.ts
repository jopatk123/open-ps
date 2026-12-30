import { expect, type Page } from '@playwright/test';
import { test } from './releaseServer';
import { createDocument } from './helpers';

async function installClipboard(page: Page, mode: 'denied' | 'granted' | 'slow') {
  await page.addInitScript((mode) => {
    const image = document.createElement('canvas');
    image.width = 41;
    image.height = 27;
    const ctx = image.getContext('2d')!;
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, 41, 27);
    const png = new Promise<Blob>((resolve) => image.toBlob((blob) => resolve(blob!)));
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: mode === 'granted' ? 'granted' : 'prompt' }) },
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        read: async () => {
          if (mode === 'denied') throw new DOMException('disabled', 'NotAllowedError');
          if (mode === 'slow')
            await new Promise((resolve) =>
              window.addEventListener('finish-read', resolve, { once: true }),
            );
          return [
            {
              types: ['image/png', 'image/webp', 'image/jpeg'],
              getType: async (type: string) => {
                if (type === 'image/png') throw Error('unavailable');
                if (type === 'image/webp') return new Blob(['invalid'], { type });
                return png;
              },
            },
          ];
        },
      },
    });
  }, mode);
}

test('新建切换物理单位、交换宽高、校验并保存最近设置', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.keyboard.press('ControlOrMeta+Alt+n');
  const dialog = page.getByRole('dialog');
  const width = dialog.locator('#new-width');
  const height = dialog.locator('#new-height');
  const unit = dialog.locator('#new-unit');
  const ok = dialog.locator('[data-dialog-ok]');
  await dialog.locator('#new-preset').selectOption('a4');
  await expect(width).toHaveValue('210');
  await expect(height).toHaveValue('297');
  await expect(dialog).toContainText('2480 × 3508');
  await unit.selectOption('cm');
  await expect(width).toHaveValue('21');
  await dialog.locator('#new-resolution').fill('100');
  await expect(width).toHaveValue('21');
  await width.fill('2.54');
  await height.fill('5.08');
  await dialog.getByText('交换宽高').click();
  await unit.selectOption('px');
  await expect(width).toHaveValue('200');
  await expect(height).toHaveValue('100');
  await width.fill('8193');
  await expect(ok).toBeDisabled();
  await width.fill('200');
  await dialog.locator('#new-bg').selectOption('transparent');
  await ok.click();
  await expect(page.getByText('200 × 100 像素')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Alt+n');
  await expect(width).toHaveValue('200');
  await expect(dialog.locator('#new-bg')).toHaveValue('transparent');
  await expect(dialog.locator('#new-resolution')).toHaveValue('100');
});

test('拒绝读取时快捷键打开粘贴窗口，手动粘贴只新开标签', async ({ page, releaseUrl }) => {
  await installClipboard(page, 'denied');
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 30, height: 20 });
  await page.keyboard.press('ControlOrMeta+Alt+v');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('未允许读取');
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 17;
    const data = new DataTransfer();
    const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)));
    data.items.add(new File([png], 'img.png', { type: 'image/png' }));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.body.dispatchEvent(event);
  });
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByText('32 × 17 像素')).toBeVisible();
});

test('已授权时自动识别，跳过读取失败和解码失败的格式，可只用尺寸', async ({ page, releaseUrl }) => {
  await installClipboard(page, 'granted');
  await page.goto(releaseUrl.href);
  await page.keyboard.press('ControlOrMeta+Alt+n');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('canvas')).toBeVisible();
  await expect(dialog.locator('#new-width')).toHaveValue('41');
  await dialog.getByRole('checkbox').uncheck();
  await expect(dialog.locator('#new-width')).toBeEditable();
  await dialog.locator('[data-dialog-ok]').click();
  await expect(page.getByText('41 × 27 像素')).toBeVisible();
});

test('慢读取不会覆盖新选的预设或在取消后建档', async ({ page, releaseUrl }) => {
  await installClipboard(page, 'slow');
  await page.goto(releaseUrl.href);
  await page.keyboard.press('ControlOrMeta+Alt+n');
  const dialog = page.getByRole('dialog');
  const preset = dialog.locator('#new-preset');
  await preset.selectOption('clipboard');
  await preset.selectOption('800x600');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-read')));
  await expect(dialog.locator('#new-width')).toHaveValue('800');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+Alt+v');
  await expect(dialog).toContainText('正在读取');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-read')));
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('剪贴板刷新失败时清除旧预览，拖入新图片后恢复建档', async ({ page, releaseUrl }) => {
  await installClipboard(page, 'granted');
  await page.goto(releaseUrl.href);
  await page.keyboard.press('ControlOrMeta+Alt+n');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('canvas')).toBeVisible();
  await page.evaluate(() => {
    navigator.clipboard.read = async () => [];
  });
  await dialog.getByRole('button', { name: '重新读取' }).click();
  await expect(dialog.locator('canvas')).toHaveCount(0);
  await expect(dialog.locator('[data-dialog-ok]')).toBeDisabled();
  await dialog.locator('.clip').evaluate(async (target) => {
    const canvas = document.createElement('canvas');
    canvas.width = 19;
    canvas.height = 23;
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'dropped.png', { type: 'image/png' }));
    target.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }),
    );
  });
  await expect(dialog.locator('#new-width')).toHaveValue('19');
  await dialog.locator('[data-dialog-ok]').click();
  await expect(page.getByText('19 × 23 像素')).toBeVisible();
});
