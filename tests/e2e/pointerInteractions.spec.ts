import { expect } from '@playwright/test';
import { createDocument } from './helpers';
import { test } from './releaseServer';

test('对话框拖动忽略其他指针，失焦后保留位置', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: '新建…' }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  const title = dialog.locator('.titlebar');
  const start = (await title.boundingBox())!;
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 20);
  await expect.poll(async () => (await title.boundingBox())?.x).toBeCloseTo(start.x + 30);
  await title.evaluate((el) => {
    el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 99 }));
  });
  await page.mouse.move(x + 40, y + 30);
  await expect.poll(async () => (await title.boundingBox())?.x).toBeCloseTo(start.x + 40);

  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.move(x + 50, y + 40);
  await page.mouse.up();
  expect((await title.boundingBox())?.x).toBeCloseTo(start.x + 40);
});

for (const { name, lostCapture } of [
  { name: '窗口失焦', lostCapture: false },
  { name: '丢失指针捕获', lostCapture: true },
]) {
  test(`图层排序跟随发起拖动的指针，${name}时按预览排序`, async ({ page, releaseUrl }) => {
    await page.goto(releaseUrl.href);
    await createDocument(page, { width: 80, height: 80 });
    const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
    const add = page.getByRole('button', { name: '创建新图层' });
    await add.click();
    await add.click();
    await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
    const first = layers.nth(0);
    await first.evaluate((el) => {
      el.addEventListener(
        'gotpointercapture',
        (event) => {
          el.setAttribute('data-pointer-id', String((event as PointerEvent).pointerId));
        },
        { once: true },
      );
    });
    const top = (await first.locator('.name').boundingBox())!;
    const middle = (await layers.nth(1).boundingBox())!;
    const x = top.x + top.width / 2;
    await page.mouse.move(x, top.y + top.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, middle.y + middle.height - 2);
    await expect(layers.nth(2)).toHaveClass(/drop-before/);

    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 99, clientY: 0 }));
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 99 }));
    });
    await expect(layers.nth(2)).toHaveClass(/drop-before/);
    await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);

    if (lostCapture) {
      await page.mouse.move(x, middle.y + middle.height - 1);
      await expect(first).toHaveAttribute('data-pointer-id', /\d+/);
      await first.evaluate((el) =>
        el.releasePointerCapture(Number(el.getAttribute('data-pointer-id'))),
      );
      await page.mouse.move(x, top.y);
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    }
    await expect(layers).toHaveText(['图层 1', '图层 2', '背景']);
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  });
}

test('框选丢失指针捕获后仍跟随后续拖动并提交', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page);
  await page.keyboard.press('m');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await host.evaluate((el) => {
    el.addEventListener(
      'gotpointercapture',
      (event) => {
        el.setAttribute('data-pointer-id', String((event as PointerEvent).pointerId));
      },
      { once: true },
    );
  });

  await page.mouse.move(x - 30, y - 20);
  await page.mouse.down();
  await page.mouse.move(x, y);
  await host.evaluate((el) => el.releasePointerCapture(Number(el.getAttribute('data-pointer-id'))));
  await page.mouse.move(x + 30, y + 20);
  await page.mouse.up();

  const selection = page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true });
  const deselect = page
    .getByRole('menu', { name: '选择' })
    .getByRole('menuitem', { name: /取消选择/ });
  await selection.click();
  await expect(deselect).not.toHaveAttribute('aria-disabled', 'true');
});

test('框选收到指针取消时提交当前选框，下一次拖动仍可使用', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page);
  await page.keyboard.press('m');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await host.evaluate((el) => {
    el.addEventListener(
      'gotpointercapture',
      (event) => {
        el.setAttribute('data-pointer-id', String((event as PointerEvent).pointerId));
      },
      { once: true },
    );
  });

  await page.mouse.move(x - 40, y - 30);
  await page.mouse.down();
  await page.mouse.move(x, y);
  await host.evaluate((el) => {
    window.dispatchEvent(
      new PointerEvent('pointercancel', {
        pointerId: Number(el.getAttribute('data-pointer-id')),
        bubbles: true,
      }),
    );
  });
  await page.mouse.up();

  const selection = page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true });
  const deselect = page
    .getByRole('menu', { name: '选择' })
    .getByRole('menuitem', { name: /取消选择/ });
  await selection.click();
  await expect(deselect).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 30);
  await page.mouse.up();
  await selection.click();
  await expect(deselect).not.toHaveAttribute('aria-disabled', 'true');
});

test('裁剪选项栏支持键盘取消，画布获得焦点时 Enter 提交', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: '新建…' }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.getByRole('button', { name: '裁剪工具 (C)' }).click();
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  async function drag() {
    await page.mouse.move(x - 40, y - 30);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 30);
    await page.mouse.up();
  }

  const cancel = page.getByRole('button', { name: '取消当前操作' });
  await drag();
  await expect(cancel).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(cancel).toBeEnabled();
  await cancel.press('Enter');
  await expect(cancel).toBeDisabled();
  const dimensions = page.getByText('1920 × 1080 像素', { exact: true });
  await expect(dimensions).toBeVisible();

  await drag();
  await expect(host).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cancel).toBeDisabled();
  await expect(dimensions).toBeHidden();
  await page.getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menuitem', { name: '撤销 裁剪' }).click();
  await expect(dimensions).toBeVisible();
});

for (const { name, interrupt } of [
  { name: '丢失指针捕获后仍跟随并在松手时提交', interrupt: 'lostcapture' as const },
  { name: '收到指针取消事件后提交最后一次预览', interrupt: 'cancel' as const },
  { name: '窗口失焦后提交最后一次预览', interrupt: 'blur' as const },
]) {
  test(`拖动图层时可预览，${name}`, async ({ page, releaseUrl }) => {
    await page.goto(releaseUrl.href);
    await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
    await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: '新建…' }).click();
    const dialog = page.getByRole('dialog', { name: '新建' });
    await dialog.locator('#new-width').fill('80');
    await dialog.locator('#new-height').fill('80');
    await dialog.getByRole('button', { name: '确定' }).click();
    const host = page.getByRole('region', { name: '画布' });
    const screen = host.locator('canvas.screen');
    const row = () =>
      screen.evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas
          .getContext('2d')!
          .getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1);
        return Array.from(pixels.data).filter((_, i) => i % 4 === 0);
      });
    await expect.poll(async () => (await row()).includes(255)).toBe(true);
    const left = (await row()).indexOf(255);
    const atLeft = async () => (await row()).slice(left + 2, left + 18);
    const tab = page.getByRole('tab');
    const box = (await host.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await expect.poll(async () => (await atLeft()).every((red) => red === 255)).toBe(true);
    await host.evaluate((el) => {
      el.addEventListener(
        'gotpointercapture',
        (event) => {
          el.setAttribute('data-pointer-id', String((event as PointerEvent).pointerId));
        },
        { once: true },
      );
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y);
    await expect.poll(atLeft).toContain(205);
    await expect(tab).not.toHaveText(/\*$/);
    const preview = await row();
    await host.evaluate((el, kind) => {
      const pointerId = Number(el.getAttribute('data-pointer-id'));
      if (kind === 'lostcapture') {
        el.releasePointerCapture(pointerId);
        return;
      }
      if (kind === 'blur') window.dispatchEvent(new Event('blur'));
      else {
        window.dispatchEvent(
          new PointerEvent('pointercancel', { pointerId, clientX: 0, clientY: 0 }),
        );
      }
    }, interrupt);
    if (interrupt === 'lostcapture') {
      await page.mouse.move(x + 31, y);
      await expect(tab).not.toHaveText(/\*$/);
      await expect.poll(atLeft).toContain(205);
    } else {
      await expect(tab).toHaveText(/\*$/);
      await expect.poll(row).toEqual(preview);
    }
    await page.mouse.up();
    await expect(tab).toHaveText(/\*$/);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await atLeft()).every((red) => red === 255)).toBe(true);
    await expect(tab).not.toHaveText(/\*$/);
  });
}
