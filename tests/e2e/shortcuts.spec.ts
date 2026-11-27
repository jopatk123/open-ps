import { expect, type Page } from '@playwright/test';
import { createDocument, embedFrame, setPickerColor, setZoom } from './helpers';
import { test } from './releaseServer';

test('菜单快捷键打开对应对话框，并阻止浏览器保留键以外的默认行为', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 120, height: 80 });
  await setZoom(page, 100);
  const canvas = page.getByLabel('画布');
  const root = page.locator('html');
  await root.evaluate((element) => {
    window.addEventListener('keydown', (event) => {
      element.setAttribute('data-last-keydown', `${event.code}:${event.defaultPrevented}`);
    });
  });

  async function press(shortcut: string, code: string, prevented = true) {
    await root.evaluate((element) => element.removeAttribute('data-last-keydown'));
    await page.keyboard.press(`ControlOrMeta+${shortcut}`);
    await expect(root).toHaveAttribute('data-last-keydown', `${code}:${prevented}`);
  }

  await canvas.click();
  await press('n', 'KeyN', false);
  await press('Shift+n', 'KeyN', false);
  await press('t', 'KeyT', false);
  await expect(page.getByRole('dialog')).toBeHidden();
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['背景']);
  const applyTransform = page.locator('[data-transform="commit"]');
  await expect(applyTransform).toBeHidden();

  await press('Alt+n', 'KeyN');
  await expect(page.getByRole('dialog', { name: '新建' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('o', 'KeyO');
  await expect(page.getByRole('dialog', { name: '打开' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('s', 'KeyS');
  await expect(page.getByRole('dialog', { name: '导出（另存为）' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Shift+s', 'KeyS');
  await expect(page.getByRole('dialog', { name: '导出（另存为）' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Alt+c', 'KeyC');
  await expect(page.getByRole('dialog', { name: '画布大小' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Alt+i', 'KeyI');
  await expect(page.getByRole('dialog', { name: '图像大小' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('u', 'KeyU');
  await expect(page.getByRole('dialog', { name: '色相/饱和度' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('j', 'KeyJ');
  await expect(layers).toHaveText(['背景 副本', '背景']);

  await canvas.click();
  await press('a', 'KeyA');
  await page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true }).click();
  await expect(
    page.getByRole('menu', { name: '选择' }).getByRole('menuitem', { name: /取消选择/ }),
  ).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('Shift+F6');
  await expect(page.getByRole('dialog', { name: '羽化选区' })).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await page.keyboard.press('m');
  await expect(page.locator('[data-marquee-shape="ellipse"]')).toBeVisible();
  await page.locator('[data-marquee-shape="ellipse"]').click();
  await expect(page.locator('[data-marquee-shape="ellipse"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await canvas.click();
  await press('c', 'KeyC');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(layers).toHaveText(['图层 1', '背景 副本', '背景']);

  await press('Alt+Shift+n', 'KeyN');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景 副本', '背景']);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('toolbar', { name: '工具' })).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('toolbar', { name: '工具' })).toBeVisible();

  await canvas.click();
  await press('Alt+t', 'KeyT');
  await expect(applyTransform).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click();
  await press('Equal', 'Equal');
  await expect(page.getByRole('textbox', { name: '缩放比例' })).toHaveValue('200%');
  await press('Minus', 'Minus');
  await expect(page.getByRole('textbox', { name: '缩放比例' })).toHaveValue('100%');
});

test('单像素选区按最大半径羽化后仍可取消选择', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 1, height: 1 });
  await page.getByLabel('画布').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Shift+F6');
  const dialog = page.getByRole('dialog', { name: '羽化选区' });
  await dialog.getByRole('spinbutton').fill('250');
  await dialog.getByRole('button', { name: '确定' }).click();

  await expect(page.getByRole('status').filter({ hasText: '选区边界不可见' })).toBeVisible();
  await page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true }).click();
  const deselect = page
    .getByRole('menu', { name: '选择' })
    .getByRole('menuitem', { name: /取消选择/ });
  await expect(deselect).not.toHaveAttribute('aria-disabled', 'true');
});

test('受限 iframe 失去焦点后，点击画布可恢复快捷键', async ({ page, releaseUrl }) => {
  const frame = await embedFrame(page, releaseUrl);
  await createDocument(frame, { width: 80, height: 60 });
  const dialog = frame.getByRole('dialog', { name: '导出（另存为）' });
  const hostButton = page.getByRole('button', { name: '宿主页' });
  await hostButton.click();
  await expect(hostButton).toBeFocused();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeHidden();

  await frame.getByLabel('画布').click();
  await expect(frame.getByLabel('画布')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeVisible();
});

async function mockImageClipboard(page: Page) {
  await page.addInitScript(() => {
    let contents: ClipboardItem[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        write: async (items: ClipboardItem[]) => {
          await items[0]!.getType('image/png');
          contents = items;
        },
        read: async () => contents,
      },
    });
  });
}

test('文件菜单读取系统剪贴板，新建预设使用选中时的图像', async ({ page, releaseUrl }) => {
  await mockImageClipboard(page);
  await page.goto(releaseUrl.href);

  async function writeImage(width: number, height: number) {
    await page.evaluate(
      async ({ width, height }) => {
        const image = document.createElement('canvas');
        image.width = width;
        image.height = height;
        const ctx = image.getContext('2d')!;
        ctx.fillStyle = '#f00';
        ctx.fillRect(0, 0, width, height);
        const png = await new Promise<Blob>((resolve) => image.toBlob((blob) => resolve(blob!)));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      },
      { width, height },
    );
  }

  const file = page.getByRole('menuitem', { name: '文件', exact: true });
  const tabs = page.getByRole('tab');
  await writeImage(23, 17);
  await file.click();
  await page.getByRole('menuitem', { name: '从剪贴板新建' }).click();
  await expect(tabs).toHaveCount(1);
  await expect(page.getByText('23 × 17 像素')).toBeVisible();

  await writeImage(31, 29);
  await file.click();
  await page.getByRole('menuitem', { name: '新建…' }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-name').fill('剪贴板样图');
  await dialog.locator('#new-preset').selectOption('clipboard');
  await expect(dialog.locator('#new-width')).toHaveValue('31');
  await expect(dialog.locator('#new-height')).toHaveValue('29');
  await expect(dialog.locator('#new-width')).toHaveAttribute('readonly', '');
  await writeImage(47, 43);
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(tabs).toHaveCount(2);
  await expect(tabs.last()).toHaveText(/剪贴板样图/);
  await expect(page.getByText('31 × 29 像素')).toBeVisible();
});

test('系统剪贴板中的站内剪切保留原位，外部图片居中粘贴', async ({ page, releaseUrl }) => {
  await mockImageClipboard(page);
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 120, height: 80 });
  await setZoom(page, 100);
  const canvas = page.getByLabel('画布');
  const box = (await canvas.boundingBox())!;
  const x = Math.floor(box.width / 2);
  const y = Math.floor(box.height / 2);
  const sample = (offset: number, sampleY = y) =>
    canvas
      .locator('canvas.screen')
      .evaluate(
        (screen: HTMLCanvasElement, point) =>
          Array.from(
            screen
              .getContext('2d')!
              .getImageData(point.x * devicePixelRatio, point.y * devicePixelRatio, 1, 1).data,
          ),
        { x: x + offset, y: sampleY },
      );
  await setPickerColor(page, '000000');
  await canvas.focus();
  await page.keyboard.press('m');
  await page.mouse.move(box.x + x - 44, box.y + y - 4);
  await page.mouse.down();
  await page.mouse.move(box.x + x - 36, box.y + y + 4);
  await page.mouse.up();
  const black = [0, 0, 0, 255];
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sample(-40)).toEqual(black);
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(() => sample(-40)).not.toEqual(black);
  await expect
    .poll(() => page.evaluate(async () => (await navigator.clipboard.read()).length))
    .toBe(1);

  // 键盘粘贴走浏览器提供的图片事件。
  await canvas.evaluate(async (host) => {
    const [item] = await navigator.clipboard.read();
    const png = await item!.getType('image/png');
    const data = new DataTransfer();
    data.items.add(new File([png], 'clipboard.png', { type: 'image/png' }));
    host.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    );
  });
  await expect.poll(() => sample(-40)).toEqual(black);

  const documentCenterY = await canvas
    .locator('canvas.screen')
    .evaluate((screen: HTMLCanvasElement, columnX) => {
      const stripe = screen
        .getContext('2d')!
        .getImageData(columnX * devicePixelRatio, 0, 1, screen.height);
      const whiteRows = [];
      for (let row = 0; row < screen.height; row++) {
        if (stripe.data[row * 4] === 255) whiteRows.push(row);
      }
      return (whiteRows[0]! + whiteRows.at(-1)!) / 2 / devicePixelRatio;
    }, x);
  await page.evaluate(async () => {
    const image = document.createElement('canvas');
    image.width = image.height = 8;
    const ctx = image.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 8, 8);
    const png = await new Promise<Blob>((resolve) => image.toBlob((blob) => resolve(blob!)));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  });
  const menu = page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true });
  await menu.click();
  await page.getByRole('menu', { name: '编辑' }).getByRole('menuitem', { name: /^粘贴/ }).click();
  await expect.poll(() => sample(0, documentCenterY)).toEqual([255, 0, 0, 255]);
  await expect.poll(() => sample(-40)).toEqual(black);
});
