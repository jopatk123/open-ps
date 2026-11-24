import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { buildSolidPdf } from '../fixtures/pdf/solidPdf';
import { createDocument, embedFrame } from './helpers';
import { test } from './releaseServer';

test('工具快捷键和新建对话框可用', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const toolbar = page.getByRole('toolbar');
  await expect(toolbar.getByRole('button', { name: '移动工具 (V)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('b');
  await expect(toolbar.getByRole('button', { name: '画笔工具 (B)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#new-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('新建文档、图层面板与撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ .+% \(背景, RGB\/8\)/);
  await expect(page.getByText('1920 × 1080 像素')).toBeVisible();
  await expect(page.getByLabel('画布')).toBeVisible();

  const zoom = page.getByRole('textbox', { name: '缩放比例' });
  await zoom.fill('200');
  await zoom.press('Enter');
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ 200% \(背景, RGB\/8\)/);
  await zoom.fill('100');
  await zoom.press('Enter');
  await expect(page.getByRole('tab')).toHaveText(/未命名-1 @ 100% \(背景, RGB\/8\)/);

  const layers = page.getByRole('listbox', { name: '图层' });
  await page.getByRole('button', { name: '创建新图层' }).click();
  await expect(layers.getByRole('option')).toHaveText(['图层 1', '背景']);

  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menu', { name: '编辑' }).getByRole('menuitem', { name: /撤销/ }).click();
  await expect(layers.getByRole('option')).toHaveText(['背景']);
});

test('钢笔折线可用选项栏和快捷键建立及合并选区', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: '钢笔工具 (P)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const makeSel = page.getByRole('button', { name: '建立选区' });
  await expect(makeSel).toBeDisabled();
  const canvas = page.getByLabel('画布');
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const drawTriangle = async (offset = 0) => {
    await page.mouse.click(x + offset, y);
    await page.mouse.click(x + offset + 90, y);
    await page.mouse.click(x + offset, y + 90);
    await expect(makeSel).toBeEnabled();
  };
  const selectMenu = page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true });
  const deselect = page.getByRole('menu', { name: '选择' }).getByRole('menuitem', {
    name: /取消选择/,
  });
  const expectSelection = async (exists: boolean) => {
    await selectMenu.click();
    await expect(deselect).toHaveAttribute('aria-disabled', String(!exists));
    await page.keyboard.press('Escape');
  };

  await drawTriangle();
  await makeSel.click();
  await expect(makeSel).toBeDisabled();
  await expectSelection(true);

  await drawTriangle();
  await page.keyboard.press('Alt+Enter');
  await expect(makeSel).toBeDisabled();
  await expectSelection(false);

  await drawTriangle();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(makeSel).toBeDisabled();
  await expectSelection(true);

  await drawTriangle(-120);
  await page.keyboard.press('Shift+Alt+Enter');
  await expect(makeSel).toBeDisabled();
  await expectSelection(false);

  await drawTriangle();
  await page.keyboard.press('Enter');
  await expect(makeSel).toBeDisabled();
  await expectSelection(true);
});

test('长按 Backspace 删完钢笔锚点后保留选区内的像素', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('p');
  const host = page.getByLabel('画布');
  const box = (await host.boundingBox())!;
  const x = Math.floor(box.width / 2);
  const y = Math.floor(box.height / 2);
  await page.mouse.click(box.x + x - 20, box.y + y - 20);
  await page.mouse.click(box.x + x + 80, box.y + y - 20);
  await page.mouse.click(box.x + x - 20, box.y + y + 80);
  const makeSel = page.getByRole('button', { name: '建立选区' });
  await expect(makeSel).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(makeSel).toBeDisabled();

  const pixel = () =>
    host
      .locator('canvas.screen')
      .evaluate(
        (canvas: HTMLCanvasElement, { x, y }) =>
          Array.from(
            canvas.getContext('2d')!.getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1)
              .data,
          ),
        { x, y },
      );
  const white = [255, 255, 255, 255];
  await expect.poll(pixel).toEqual(white);
  await page.mouse.click(box.x + x, box.y + y);
  await page.keyboard.down('Backspace');
  await page.keyboard.down('Backspace');
  await page.keyboard.up('Backspace');
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  expect(await pixel()).toEqual(white);

  await page.keyboard.press('Backspace');
  await expect.poll(pixel).not.toEqual(white);
});

test('文字工具可提交图层并栅格化', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('t');
  const canvas = page.getByLabel('画布');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  const editor = page.getByLabel('文字编辑');
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await page.keyboard.type('你好');
  await expect(editor).toHaveValue('你好');
  await page.getByRole('button', { name: '右对齐文本' }).click();
  const draft = (await editor.boundingBox())!;
  expect(Math.abs(draft.x + draft.width - (box!.x + box!.width / 2))).toBeLessThan(1);
  await editor.focus();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('listbox', { name: '图层' }).getByRole('option')).toHaveText([
    '你好',
    '背景',
  ]);

  await page.getByRole('menubar').getByRole('menuitem', { name: '图层', exact: true }).click();
  await page.getByRole('menu', { name: '图层' }).getByRole('menuitem', { name: '栅格化' }).click();
  await expect(
    page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }),
  ).toBeVisible();
  await page.getByRole('menubar').getByRole('menuitem', { name: '图层', exact: true }).click();
  await expect(
    page.getByRole('menu', { name: '图层' }).getByRole('menuitem', { name: '栅格化' }),
  ).toHaveAttribute('aria-disabled', 'true');
});

test('文字自由变换可取消，提交后一步撤销可恢复文字图层', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const options = page.locator('.options-bar');
  const editor = page.getByLabel('文字编辑');
  const edit = page.getByRole('menuitem', { name: '编辑', exact: true });
  const layerMenu = page.getByRole('menuitem', { name: '图层', exact: true });
  const rasterize = page.getByRole('menuitem', { name: '栅格化', exact: true });

  async function beginTransform() {
    await edit.click();
    await page.getByRole('menuitem', { name: /^自由变换/ }).click();
    await page
      .getByRole('dialog', { name: '栅格化' })
      .getByRole('button', { name: '确定' })
      .click();
    await expect(options).toHaveAttribute('data-transform-session', '1');
  }

  await page.keyboard.press('t');
  await page.mouse.click(x, y);
  await editor.fill('Transform');
  await beginTransform();
  await page.keyboard.press('Escape');
  await expect(options).toHaveAttribute('data-transform-session', '0');
  await layerMenu.click();
  await expect(rasterize).toBeEnabled();
  await page.keyboard.press('Escape');

  await beginTransform();
  await page.mouse.move(x + 16, y + 8);
  await page.mouse.down();
  await page.mouse.move(x + 25, y + 8);
  await page.mouse.up();
  await page.keyboard.press('Enter');
  await expect(options).toHaveAttribute('data-transform-session', '0');
  await layerMenu.click();
  await expect(rasterize).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await edit.click();
  await page.getByRole('menuitem', { name: '撤销 自由变换' }).click();
  await layerMenu.click();
  await expect(rasterize).toBeEnabled();
});

test('文字栅格化确认后，画笔和选区拖动可以继续操作', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const confirm = page.getByRole('dialog', { name: '栅格化' });
  const editMenu = page.getByRole('menuitem', { name: '编辑', exact: true });
  const drag = async (fromX: number, fromY: number, toX: number, toY: number) => {
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    await page.mouse.move(toX, toY);
    await page.mouse.up();
  };

  await page.keyboard.press('t');
  await page.mouse.click(x, y);
  await page.getByLabel('文字编辑').fill('Text');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('b');
  await page.mouse.click(x - 80, y - 80);
  await expect(confirm).toBeHidden();
  await page.mouse.click(x + 4, y + 4);
  await confirm.getByRole('button', { name: '确定' }).click();
  await page.mouse.click(x + 7, y + 7);
  for (const undo of [/^撤销 画笔/, /^撤销 画笔/, /^撤销 栅格化/]) {
    await editMenu.click();
    await expect(page.getByRole('menuitem', { name: undo })).toBeVisible();
    await page.getByRole('menuitem', { name: undo }).click();
  }

  await page.keyboard.press('m');
  await drag(x - 5, y - 5, x + 45, y + 30);
  await page.keyboard.press('v');
  await drag(x + 4, y + 4, x + 14, y + 4);
  await confirm.getByRole('button', { name: '确定' }).click();
  await drag(x + 4, y + 4, x + 14, y + 4);
  await editMenu.click();
  await expect(page.getByRole('menuitem', { name: /^撤销 移动/ })).toBeVisible();
});

test('窗口失焦后仍可修正超限的文字草稿', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  const host = page.getByRole('region', { name: '画布' });
  await page.keyboard.press('t');
  await host.click();
  const editor = page.getByLabel('文字编辑');
  const draft = '文字\n'.repeat(300);
  await editor.fill(draft);
  await page.keyboard.press('Control+Enter');
  await expect(editor).toHaveValue(draft);

  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(editor).toHaveValue(draft);
  await editor.fill('修改后的文字');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('option', { name: '修改后的文字' })).toBeVisible();
});

test('键盘调整滑杆可撤销，切换图层前提交旧图层的文本输入', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const menubar = page.getByRole('menubar');
  await menubar.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.getByRole('button', { name: '创建新图层' }).click();

  const panel = page.getByRole('region', { name: '图层' });
  const opacity = panel.getByRole('textbox', { name: '不透明度' });
  await panel.locator('.popup-btn').click();
  await panel.getByRole('slider', { name: '不透明度' }).press('ArrowLeft');
  await expect(opacity).toHaveValue('99%');
  await menubar.getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page
    .getByRole('menu', { name: '编辑' })
    .getByRole('menuitem', { name: '撤销 图层不透明度' })
    .click();
  await expect(opacity).toHaveValue('100%');

  await opacity.fill('45');
  await panel.getByText('背景', { exact: true }).click();
  await expect(opacity).toHaveValue('100%');
  await panel.getByText('图层 1', { exact: true }).click();
  await expect(opacity).toHaveValue('45%');
});

test('图层面板可切换混合模式并通过快捷键撤销和重做', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const menubar = page.getByRole('menubar');
  await menubar.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.getByRole('button', { name: '创建新图层' }).click();

  const panel = page.getByRole('region', { name: '图层' });
  const blend = panel.getByRole('combobox', { name: '混合模式' });
  await expect(blend).toHaveValue('normal');
  await blend.focus();
  await blend.selectOption('multiply');
  await expect(blend).toHaveValue('multiply');
  await expect(blend).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(blend).toHaveValue('normal');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(blend).toHaveValue('multiply');

  await menubar.getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page
    .getByRole('menu', { name: '编辑' })
    .getByRole('menuitem', { name: '撤销 图层混合模式' })
    .click();
  await expect(blend).toHaveValue('normal');

  await blend.selectOption('screen');
  await panel.getByText('背景', { exact: true }).click();
  await expect(blend).toHaveValue('normal');
  await panel.getByText('图层 1', { exact: true }).click();
  await expect(blend).toHaveValue('screen');
});

test('滚轮一次即可缩放，按档缩放跳过相同的显示百分比', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();

  const zoom = page.getByRole('textbox', { name: '缩放比例' });
  await zoom.fill('100');
  await zoom.press('Enter');
  const host = page.getByRole('region', { name: '画布' });
  const fineScroll = (deltaY: number) =>
    host.dispatchEvent('wheel', { altKey: true, deltaY, cancelable: true });
  await fineScroll(-12);
  await expect(zoom).toHaveValue('103.53%');
  await fineScroll(12);
  await expect(zoom).toHaveValue('100%');

  const scroll = () => host.dispatchEvent('wheel', { altKey: true, deltaY: 100, cancelable: true });
  await scroll();
  await expect(zoom).toHaveValue('66.67%');
  await zoom.fill('123');
  await zoom.press('Escape');
  await expect(zoom).toHaveValue('66.67%');
  await zoom.fill('66.67');
  await zoom.press('Enter');
  await scroll();
  await expect(zoom).toHaveValue('50%');
});

test('矩形选区、反选与取消选择', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('m');
  const host = page.getByRole('region', { name: '画布' });
  await expect(host).toHaveCSS('cursor', 'crosshair');
  const box = (await host.boundingBox())!;
  await page.mouse.move(box.x + 80, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 180);
  await page.mouse.up();

  const selectMenu = page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true });
  await selectMenu.click();
  const deselect = page
    .getByRole('menu', { name: '选择' })
    .getByRole('menuitem', { name: /取消选择/ });
  await expect(deselect).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('menu', { name: '选择' }).getByRole('menuitem', { name: /反选/ }).click();
  await selectMenu.click();
  await deselect.click();
  await selectMenu.click();
  await expect(deselect).toHaveAttribute('aria-disabled', 'true');
});

test('丢失指针捕获时取消框选，下一次拖动仍可提交', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('m');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await host.evaluate((el) => {
    el.addEventListener(
      'gotpointercapture',
      (event) => {
        el.releasePointerCapture((event as PointerEvent).pointerId);
      },
      { once: true },
    );
  });
  async function drag() {
    await page.mouse.move(x - 30, y - 20);
    await page.mouse.down();
    await page.mouse.move(x, y);
    await page.mouse.move(x + 30, y + 20);
    await page.mouse.up();
  }

  await drag();
  const selection = page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true });
  const deselect = page
    .getByRole('menu', { name: '选择' })
    .getByRole('menuitem', { name: /取消选择/ });
  await selection.click();
  await expect(deselect).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await drag();
  await selection.click();
  await expect(deselect).not.toHaveAttribute('aria-disabled', 'true');
});

test('裁剪选项栏支持键盘取消，画布获得焦点时 Enter 提交', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: /新建/ }).click();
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

test('图像大小切换单位保留精确尺寸，画布相对尺寸不可留空', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  const image = page.getByRole('menuitem', { name: '图像', exact: true });
  await image.click();
  await page.getByRole('menuitem', { name: /图像大小/ }).click();
  const resize = page.getByRole('dialog', { name: '图像大小' });
  const width = resize.locator('#is-w');
  await width.fill('1911');
  const units = resize.locator('select').first();
  await units.selectOption('percent');
  await expect(width).toHaveValue('99.53125');
  await units.selectOption('px');
  await expect(width).toHaveValue('1911');
  await width.press('Enter');
  await expect(page.getByText('1911 × 1075 像素', { exact: true })).toBeVisible();

  await image.click();
  await page.getByRole('menuitem', { name: /画布大小/ }).click();
  const canvas = page.getByRole('dialog', { name: '画布大小' });
  await canvas.getByRole('checkbox', { name: '相对' }).check();
  await canvas.locator('#cs-w').fill('');
  await expect(canvas.getByRole('button', { name: '确定' })).toBeDisabled();
  await canvas.locator('#cs-w').fill('1');
  await canvas.locator('#cs-ext').selectOption('white');
  await canvas.getByRole('button', { name: '确定' }).click();
  await expect(page.getByText('1912 × 1075 像素', { exact: true })).toBeVisible();
});

test('复制图层到已有标签，合并隐藏层需确认且可一步撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  async function createDocument() {
    await page.getByRole('menuitem', { name: '文件', exact: true }).click();
    await page.getByRole('menuitem', { name: /新建/ }).click();
    const dialog = page.getByRole('dialog', { name: '新建' });
    await dialog.locator('#new-width').fill('24');
    await dialog.locator('#new-height').fill('24');
    await dialog.getByRole('button', { name: '确定' }).click();
  }
  await createDocument();
  await createDocument();
  const layersMenu = page.getByRole('menuitem', { name: '图层', exact: true });
  await layersMenu.click();
  await page.getByRole('menuitem', { name: /复制图层到/ }).click();
  const duplicate = page.getByRole('dialog', { name: '复制图层到' });
  await duplicate.locator('#dup-name').fill('跨文档副本');
  await duplicate.locator('#dup-doc').selectOption({ label: '未命名-1' });
  await duplicate.getByRole('button', { name: '确定' }).click();
  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['背景']);
  await page.getByRole('tab', { name: /未命名-1/ }).click();
  await expect(layers).toHaveText(['跨文档副本', '背景']);

  const eye = layers.first().getByRole('button', { name: '指示图层可见性' });
  await eye.click();
  async function openMerge() {
    await layersMenu.click();
    await page.getByRole('menuitem', { name: /合并所有图层/ }).click();
  }
  await openMerge();
  const confirm = page.getByRole('dialog', { name: '合并图层' });
  await confirm.getByRole('button', { name: '取消' }).click();
  await expect(layers).toHaveText(['跨文档副本', '背景']);
  await openMerge();
  await confirm.getByRole('button', { name: '确定' }).click();
  await expect(layers).toHaveText(['背景']);
  await page.getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menuitem', { name: '撤销 合并图层' }).click();
  await expect(layers).toHaveText(['跨文档副本', '背景']);
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
});

test('清除与填充只改变选区内的像素，并支持撤销', async ({ page, releaseUrl }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('m');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const x = Math.floor(box.width / 2);
  const y = Math.floor(box.height / 2);
  await page.mouse.move(box.x + x - 30, box.y + y - 30);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 30, box.y + y + 30);
  await page.mouse.up();

  const colors = () =>
    host.locator('canvas.screen').evaluate(
      (canvas: HTMLCanvasElement, { x, y }) => {
        const ctx = canvas.getContext('2d')!;
        const pixel = (offset: number) =>
          Array.from(
            ctx.getImageData((x + offset) * devicePixelRatio, y * devicePixelRatio, 1, 1).data,
          );
        return [-8, -4, 0, 4, 8, 50].map(pixel);
      },
      { x, y },
    );
  const white = [255, 255, 255, 255];
  const original = Array.from({ length: 6 }, () => white);
  await expect.poll(colors).toEqual(original);
  await page.keyboard.press('Delete');
  await expect.poll(colors).not.toEqual(original);
  const cleared = await colors();
  expect(cleared.at(-1)).toEqual(white);
  await page.keyboard.press('Alt+Backspace');
  const black = [0, 0, 0, 255];
  await expect.poll(colors).toEqual([black, black, black, black, black, white]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(colors).toEqual(cleared);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(colors).toEqual(original);
  expect(pageErrors).toEqual([]);
});

test('魔棒建立选区，填充工具按颜色填前景色并可撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('80');
  await dialog.locator('#new-height').fill('80');
  await dialog.getByRole('button', { name: '确定' }).click();

  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  await page.keyboard.press('w');
  await expect(
    page.getByRole('toolbar').getByRole('button', { name: '魔棒工具 (W)' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.options-bar')).toContainText('容差:');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const selectMenu = page.getByRole('menubar').getByRole('menuitem', { name: '选择', exact: true });
  await selectMenu.click();
  await expect(
    page.getByRole('menu', { name: '选择' }).getByRole('menuitem', { name: /取消选择/ }),
  ).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await page.keyboard.press('g');
  const screen = host.locator('canvas.screen');
  const center = () =>
    screen.evaluate((canvas: HTMLCanvasElement) =>
      Array.from(
        canvas
          .getContext('2d')!
          .getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data,
      ),
    );
  await expect.poll(center).toEqual([255, 255, 255, 255]);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(center).toEqual([0, 0, 0, 255]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(center).toEqual([255, 255, 255, 255]);
});

test('发布包在大图上通过 Worker 建立选区和填充', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('2100');
  await dialog.locator('#new-height').fill('2000');
  await dialog.getByRole('button', { name: '确定' }).click();

  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const clickCenter = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const pixels = (layer: 'overlay' | 'screen') =>
    host.locator(`canvas.${layer}`).evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d')!;
      if (canvas.classList.contains('overlay')) {
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0);
      }
      return Array.from(
        ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data,
      );
    });

  await page.keyboard.press('w');
  const worker = page.waitForEvent('worker');
  await clickCenter();
  await worker;
  await expect.poll(() => pixels('overlay')).toBe(true);

  await page.keyboard.press('g');
  await clickCenter();
  await expect.poll(() => pixels('screen')).toEqual([0, 0, 0, 255]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => pixels('screen')).toEqual([255, 255, 255, 255]);
});

test('发布包的高斯模糊可在小数缩放比例下预览、关闭预览和撤销提交', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  const zoom = page.getByRole('textbox', { name: '缩放比例' });
  await zoom.fill('133.33');
  await zoom.press('Enter');

  const host = page.getByRole('region', { name: '画布' });
  const centerRed = () =>
    host.locator('canvas.screen').evaluate((canvas: HTMLCanvasElement) => {
      const x = Math.floor(canvas.width / 2);
      const y = Math.floor(canvas.height / 2);
      return canvas.getContext('2d')!.getImageData(x, y, 1, 1).data[0];
    });
  await page.keyboard.press('b');
  await host.click();
  await expect.poll(centerRed).toBe(0);

  await page.getByRole('menuitem', { name: '特效', exact: true }).click();
  await page.getByRole('menuitem', { name: /高斯模糊/ }).click();
  const filter = page.getByRole('dialog', { name: '高斯模糊' });
  await filter.locator('#filter-radius').fill('20');
  await expect.poll(centerRed).toBeGreaterThan(100);
  await filter.getByRole('checkbox', { name: '预览' }).uncheck();
  await expect.poll(centerRed).toBe(0);
  await filter.getByRole('button', { name: '确定' }).click();
  await expect(filter).toBeHidden();
  await expect.poll(centerRed).toBeGreaterThan(100);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(centerRed).toBe(0);
});

test('画笔着色后可一步撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('80');
  await dialog.locator('#new-height').fill('80');
  await dialog.getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('b');
  const host = page.getByRole('region', { name: '画布' });
  await expect(host).toHaveCSS('cursor', 'none');
  const screen = host.locator('canvas.screen');
  const center = () =>
    screen.evaluate((canvas: HTMLCanvasElement) =>
      Array.from(
        canvas
          .getContext('2d')!
          .getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data,
      ),
    );
  await expect.poll(center).toEqual([255, 255, 255, 255]);
  const box = (await host.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(center).toEqual([0, 0, 0, 255]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(center).toEqual([255, 255, 255, 255]);
});

test('仿制工具把取样像素复制到落点并可撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('80');
  await dialog.locator('#new-height').fill('80');
  await dialog.getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('b');
  const host = page.getByRole('region', { name: '画布' });
  const screen = host.locator('canvas.screen');
  const box = (await host.boundingBox())!;
  const shift = 22;
  const sample = (cssDx: number) =>
    screen.evaluate(
      (canvas: HTMLCanvasElement, args: { dx: number; hostWidth: number }) => {
        const x =
          Math.floor(canvas.width / 2) + Math.round(args.dx * (canvas.width / args.hostWidth));
        const y = Math.floor(canvas.height / 2);
        return Array.from(canvas.getContext('2d')!.getImageData(x, y, 1, 1).data);
      },
      { dx: cssDx, hostWidth: box.width },
    );
  const y = box.y + box.height / 2;
  await page.mouse.click(box.x + box.width / 2, y);
  await expect.poll(() => sample(0)).toEqual([0, 0, 0, 255]);

  await page.keyboard.press('s');
  await expect(
    page.getByRole('toolbar').getByRole('button', { name: '仿制工具 (S)' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('checkbox', { name: '对齐' })).toBeChecked();
  await page.mouse.move(box.x + box.width / 2, y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.mouse.click(box.x + box.width / 2 + shift, y);
  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '撤销 仿制' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => sample(shift)).toEqual([0, 0, 0, 255]);
  expect(await sample(0)).toEqual([0, 0, 0, 255]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sample(shift)).toEqual([255, 255, 255, 255]);
  await expect.poll(() => sample(0)).toEqual([0, 0, 0, 255]);
});

for (const { name, preservePreview } of [
  { name: '丢失指针捕获后恢复原位', preservePreview: false },
  { name: '收到指针取消事件后提交最后一次预览', preservePreview: true },
]) {
  test(`拖动图层时可预览，${name}`, async ({ page, releaseUrl }) => {
    await page.goto(releaseUrl.href);
    await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
    await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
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
    if (preservePreview) {
      const preview = await row();
      await host.evaluate((el) => {
        window.dispatchEvent(
          new PointerEvent('pointercancel', {
            pointerId: Number(el.getAttribute('data-pointer-id')),
            clientX: 0,
            clientY: 0,
          }),
        );
      });
      await expect(tab).toHaveText(/\*$/);
      await expect.poll(row).toEqual(preview);
    } else {
      await host.evaluate((el) =>
        el.releasePointerCapture(Number(el.getAttribute('data-pointer-id'))),
      );
      await page.mouse.move(x + 31, y);
      await expect(tab).not.toHaveText(/\*$/);
    }
    await page.mouse.up();
    if (preservePreview) {
      await page.keyboard.press('ControlOrMeta+z');
    }
    await expect.poll(async () => (await atLeft()).every((red) => red === 255)).toBe(true);
    await expect(tab).not.toHaveText(/\*$/);
  });
}

test('逐字输入十六进制颜色并应用，再用 Alt 临时吸取白色', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  const fg = page.getByRole('button', { name: '设置前景色' });
  await fg.click();
  const picker = page.getByRole('dialog', { name: '拾色器（前景色）' });
  const hex = picker.getByLabel('#', { exact: true });
  await hex.fill('');
  await hex.pressSequentially('123abc');
  await expect(hex).toHaveValue('123abc');
  await picker.getByRole('button', { name: '确定' }).click();
  await expect(fg).toHaveCSS('background-color', 'rgb(18, 58, 188)');

  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  await page.getByRole('dialog', { name: '新建' }).getByRole('button', { name: '确定' }).click();
  await page.keyboard.press('b');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Alt');
  await expect(host).toHaveCSS('cursor', 'crosshair');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(host).toHaveCSS('cursor', 'none');
  await expect(fg).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('tab')).not.toHaveText(/\*$/);
});

test('抓手移动画布，松开空格立即结束拖动', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /新建/ }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('80');
  await dialog.locator('#new-height').fill('80');
  await dialog.getByRole('button', { name: '确定' }).click();

  const host = page.getByRole('region', { name: '画布' });
  const screen = host.locator('canvas.screen');
  const centerPixel = () =>
    screen.evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas
        .getContext('2d')!
        .getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
      return data[0];
    });
  await expect.poll(centerPixel).toBe(255);
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.click(x, y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(x + 100, y);
  await expect(host).toHaveCSS('cursor', 'grabbing');
  await expect.poll(centerPixel).toBe(149);
  await page.keyboard.up('Space');
  await page.mouse.move(x, y);
  await expect(host).toHaveCSS('cursor', 'default');
  await expect.poll(centerPixel).toBe(149);
  await page.mouse.up();
});

const DOT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRL5ErkJggg==',
  'base64',
);

test('打开图片并导出 PNG、JPEG、WebP、PDF 和工程', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /打开/ }).click();
  const open = page.getByRole('dialog', { name: '打开' });
  const chooserPromise = page.waitForEvent('filechooser');
  await open.getByRole('button', { name: '选择文件…', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: DOT_PNG });
  await expect(page.getByRole('tab')).toHaveText(/dot @ .+% \(背景, RGB\/8\)/);
  await expect(page.getByText('1 × 1 像素')).toBeVisible();

  const fileMenu = page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true });
  const exportItem = page
    .getByRole('menu', { name: '文件' })
    .getByRole('menuitem', { name: /导出/ });
  const exp = page.getByRole('dialog', { name: '导出（另存为）' });
  for (const [format, extension, signature, offset] of [
    ['png', 'png', '89504e470d0a1a0a', 0],
    ['jpeg', 'jpg', 'ffd8ff', 0],
    ['webp', 'webp', '57454250', 8],
    ['pdf', 'pdf', '25504446', 0],
    ['ops', 'ops', '504b0304', 0],
  ] as const) {
    await fileMenu.click();
    await exportItem.click();
    await expect(exp.locator('#export-name')).toHaveValue('dot');
    await exp.locator('#export-format').selectOption(format);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 5000 }),
      exp.getByRole('button', { name: '确定' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`dot.${extension}`);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(offset, offset + signature.length / 2).toString('hex')).toBe(signature);
    await expect(exp).toBeHidden();
  }
  await expect(page.getByRole('tab')).toHaveText(/dot @ .+% \(背景, RGB\/8\)$/);
});

test('把图片拖到打开对话框的标题也能导入', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /打开/ }).click();
  const dialog = page.getByRole('dialog', { name: '打开' });
  await dialog.getByText('打开', { exact: true }).evaluate(
    (title, bytes) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], '拖入.png', { type: 'image/png' }));
      title.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    },
    [...DOT_PNG],
  );
  await expect(page.getByRole('tab')).toHaveText(/^拖入 @ /);
  await expect(dialog).toBeHidden();
});

test('按 Esc 只取消当前 PDF，继续导入下一个同名 PDF', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: /打开/ }).click();
  const open = page.getByRole('dialog', { name: '打开', exact: true });
  const importPdf = page.getByRole('dialog', { name: '导入 PDF' });
  const buffer = Buffer.from(
    buildSolidPdf([
      { widthPt: 72, heightPt: 72, rgb: [220, 40, 40] },
      { widthPt: 144, heightPt: 72, rgb: [40, 220, 40] },
    ]),
  );
  await open.locator('input[type=file]').setInputFiles([
    { name: '多页.pdf', mimeType: 'application/pdf', buffer },
    { name: '多页.pdf', mimeType: 'application/pdf', buffer },
  ]);
  const pageInput = importPdf.locator('#pdf-page');
  await expect(pageInput).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(importPdf.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await pageInput.fill('2');
  await page.keyboard.press('Escape');
  await expect(importPdf.getByText(/150 × 150 像素/)).toBeVisible();
  await expect(page.locator('#open-files')).toBeAttached();
  await expect(page.getByRole('tab')).toHaveCount(0);

  await importPdf.locator('#pdf-all').check();
  await importPdf.locator('#pdf-ppi').selectOption('72');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab')).toHaveText([/^多页 @ /, /^多页-p2 @ /]);
  await expect(page.getByText('144 × 72 像素')).toBeVisible();
  await expect(open).toBeHidden();
});

test('受限 iframe 的导出预览允许右键另存为，确认保存后才清除未保存标记', async ({
  page,
  releaseUrl,
}) => {
  const frame = await embedFrame(page, releaseUrl);
  const fileMenu = frame.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true });
  const exportItem = frame
    .getByRole('menu', { name: '文件' })
    .getByRole('menuitem', { name: /导出/ });
  const dialog = frame.getByRole('dialog', { name: '导出（另存为）' });
  const preview = dialog.getByRole('img', { name: '导出预览' });
  const tab = frame.getByRole('tab');

  await createDocument(frame);
  await frame.getByRole('button', { name: '创建新图层' }).click();
  await expect(tab).toHaveText(/\*$/);

  for (const action of ['取消', '已保存']) {
    await fileMenu.click();
    await exportItem.click();
    await dialog.getByRole('button', { name: '确定' }).click();
    await expect(preview).toBeVisible();
    const allowsContextMenu = await preview.evaluate((img) =>
      img.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    );
    expect(allowsContextMenu).toBe(true);
    await expect(tab).toHaveText(/\*$/);
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  await expect(tab).not.toHaveText(/\*$/);
});
