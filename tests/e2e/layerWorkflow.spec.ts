import { expect, type Page } from '@playwright/test';
import { createDocument, setPickerColor, setZoom } from './helpers';
import { test } from './releaseServer';

function sampleCenterRgb(page: Page) {
  return page
    .getByRole('region', { name: '画布' })
    .locator('canvas.screen')
    .evaluate((canvas: HTMLCanvasElement) => {
      const x = Math.floor(canvas.width / 2);
      const y = Math.floor(canvas.height / 2);
      return [...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3)];
    });
}

test('依赖下方画面的向下合并会提示盖印，盖印后可一步撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);

  await setPickerColor(page, '646464');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([100, 100, 100]);

  const create = page.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  await setPickerColor(page, 'c8c8c8');
  await page.getByLabel('画布').focus();
  await page.keyboard.press('Alt+Backspace');
  const panel = page.getByRole('region', { name: '图层' });
  await panel.getByRole('combobox', { name: '混合模式' }).selectOption('multiply');
  // Canvas 混合取整可相差一个色阶；之后必须保持实际像素不变。
  const expected = Math.round((100 * 200) / 255);
  let before = [0, 0, 0];
  await expect
    .poll(async () => {
      before = await sampleCenterRgb(page);
      return Math.max(...before.map((channel) => Math.abs(channel - expected)));
    })
    .toBeLessThanOrEqual(1);

  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);

  const layerMenu = page.getByRole('menubar').getByRole('menuitem', { name: '图层', exact: true });
  await layers.first().click({ button: 'right' });
  await page
    .getByRole('menu', { name: '图层菜单' })
    .getByRole('menuitem', { name: /向下合并/ })
    .click();
  const confirm = page.getByRole('dialog', { name: '无法向下合并' });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('button', { name: '盖印可见图层' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(layers.first()).toBeFocused();
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual(before);

  await layerMenu.click();
  await page
    .getByRole('menu', { name: '图层' })
    .getByRole('menuitem', { name: /向下合并/ })
    .click();
  await confirm.getByRole('button', { name: '盖印可见图层' }).click();
  await expect(layers).toHaveText(['图层 3', '图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual(before);

  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await page.getByRole('menuitem', { name: '撤销 盖印可见图层' }).click();
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual(before);

  await page.getByLabel('画布').click();
  await page.keyboard.press('Shift+Alt+ControlOrMeta+KeyE');
  await expect(layers).toHaveText(['图层 3', '图层 2', '图层 1', '背景']);
});

test('正常混合取整会变色时提示盖印，画面一致时可合并并撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);
  await setPickerColor(page, '000000');

  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  const opacity = panel.getByRole('textbox', { name: '不透明度' });
  const layers = panel.getByRole('listbox', { name: '图层' }).getByRole('option');
  const canvas = page.getByRole('region', { name: '画布' });
  for (let i = 0; i < 2; i++) {
    await create.click();
    await canvas.focus();
    await page.keyboard.press('Alt+Backspace');
    await opacity.fill('50');
    await opacity.press('Enter');
  }
  // 两层 50% 黑色叠在白底后约为 63，先等画布从填充时的全黑刷新。
  await expect.poll(async () => Math.abs((await sampleCenterRgb(page))[0]! - 63)).toBeLessThan(3);
  const before = await sampleCenterRgb(page);

  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+KeyE');
  const confirm = page.getByRole('dialog', { name: '无法向下合并' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '取消' }).click();
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual(before);

  await opacity.fill('100');
  await opacity.press('Enter');
  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+KeyE');
  await expect(layers).toHaveText(['图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual([0, 0, 0]);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual([0, 0, 0]);
});

function sampleThumb(page: Page, layer: string) {
  return page.locator(`[data-layer="${layer}"] canvas`).evaluate((canvas: HTMLCanvasElement) => {
    const x = Math.floor(canvas.width / 2);
    const y = Math.floor(canvas.height / 2);
    return [...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data];
  });
}

test('图层面板显示真实缩略图，撤销和切换文档不串图', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);
  await setPickerColor(page, 'ff0000');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 0, 0, 255]);

  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 255, 255, 255]);
  await page.keyboard.press('ControlOrMeta+KeyY');
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 0, 0, 255]);

  await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
  await page.getByRole('menu', { name: '文件' }).getByRole('menuitem', { name: '新建…' }).click();
  const dialog = page.getByRole('dialog', { name: '新建' });
  await dialog.locator('#new-width').fill('32');
  await dialog.locator('#new-height').fill('32');
  await dialog.getByRole('button', { name: '确定' }).click();
  await setPickerColor(page, '0000ff');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([0, 0, 255, 255]);

  await page.getByRole('tab', { name: /未命名-1/ }).click();
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 0, 0, 255]);
});

test('图层表面改变比例后缩略图保留像素', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 255, 255, 255]);

  await page.getByRole('menuitem', { name: '图像', exact: true }).click();
  await page.getByRole('menuitem', { name: /图像大小/ }).click();
  const resize = page.getByRole('dialog', { name: '图像大小' });
  await resize.getByRole('checkbox', { name: '锁定长宽比' }).uncheck();
  await resize.locator('#is-w').fill('64');
  await resize.getByRole('button', { name: '确定' }).click();

  const thumb = page.locator('[data-layer="背景"] canvas');
  await expect(thumb).toHaveAttribute('height', '15');
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 255, 255, 255]);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(thumb).toHaveAttribute('height', '30');
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 255, 255, 255]);
});

test('填充图层只重绘该层的缩略图', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await expect.poll(() => sampleThumb(page, '背景')).toEqual([255, 255, 255, 255]);

  const background = page.locator('[data-layer="背景"] canvas');
  await background.evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!;
    const clearRect = ctx.clearRect.bind(ctx);
    ctx.clearRect = (...args) => {
      canvas.dataset.redrawn = 'true';
      clearRect(...args);
    };
  });

  await page.getByRole('button', { name: '创建新图层' }).click();
  await setPickerColor(page, '000000');
  await page.getByLabel('画布').focus();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleThumb(page, '图层 1')).toEqual([0, 0, 0, 255]);
  expect(await background.getAttribute('data-redrawn')).toBeNull();
});

test('菜单支持空格激活和 Tab 离开', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const trigger = panel.getByRole('button', { name: '面板菜单' });
  const menu = page.getByRole('menu', { name: '面板菜单' });

  await trigger.click();
  await expect(menu).toBeFocused();
  await trigger.click();
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(menu).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(panel.getByRole('combobox', { name: '混合模式' })).toBeFocused();

  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(panel.getByRole('listbox').getByRole('option')).toHaveText(['背景 副本', '背景']);
});

test('移动工具自动选择命中上层、点穿隐藏层，点空白不换层', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);

  const autoSelect = page.getByRole('checkbox', { name: '自动选择' });
  await expect(autoSelect).toBeChecked();
  await autoSelect.uncheck();
  await page.getByRole('button', { name: '创建新图层' }).click();
  await setPickerColor(page, '000000');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');

  const layers = page.getByRole('listbox', { name: '图层' }).getByRole('option');
  await layers.nth(1).click();
  await expect(layers.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('画布').click();
  await expect(layers.nth(1)).toHaveAttribute('aria-selected', 'true');

  await autoSelect.check();
  await page.getByLabel('画布').click();
  await expect(layers.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(layers.nth(0)).toHaveAttribute('data-layer', '图层 1');
  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '撤销 填充' })).toBeVisible();
  await page.keyboard.press('Escape');

  await layers.nth(0).locator('.eye').click();
  await page.getByLabel('画布').click();
  await expect(layers.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(layers.nth(1)).toHaveAttribute('data-layer', '背景');

  await layers.nth(0).locator('.eye').click();
  await layers.nth(0).click();
  const host = page.getByRole('region', { name: '画布' });
  await host.click({ position: { x: 4, y: 4 } });
  await expect(layers.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '撤销 图层可见性' })).toBeVisible();
});

test('自动选择按面板刚输入的不透明度点穿并拖动下层', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 64, height: 64 });
  await setZoom(page, 100);
  await page.getByRole('button', { name: '创建新图层' }).click();
  const host = page.getByRole('region', { name: '画布' });
  await setPickerColor(page, '000000');
  await host.focus();
  await page.keyboard.press('Alt+Backspace');

  const panel = page.getByRole('region', { name: '图层' });
  const top = panel.getByRole('option', { name: '图层 1' });
  const base = panel.getByRole('option', { name: '背景' });
  const opacity = panel.getByRole('textbox', { name: '不透明度:' });
  await opacity.fill('0');
  const box = (await host.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y);
  await page.mouse.up();

  await expect(base).toHaveAttribute('aria-selected', 'true');
  await expect(opacity).toHaveValue('100%');
  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '撤销 移动' })).toBeVisible();
  await page.keyboard.press('Escape');
  await top.click();
  await expect(opacity).toHaveValue('0%');
});

test('右键菜单作用于目标层并复制整层，面板菜单可重命名', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 64, height: 64 });
  await setZoom(page, 100);
  const panel = page.getByRole('region', { name: '图层' });
  const layers = panel.getByRole('listbox', { name: '图层' }).getByRole('option');

  await layers.click({ button: 'right' });
  const context = page.getByRole('menu', { name: '图层菜单' });
  await expect(context.getByRole('menuitem', { name: '删除图层' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Escape');

  await setPickerColor(page, 'ff0000');
  await page.getByLabel('画布').click();
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('m');
  const host = page.getByRole('region', { name: '画布' });
  const box = (await host.boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(center.x - 20, center.y - 4);
  await page.mouse.down();
  await page.mouse.move(center.x - 8, center.y + 4);
  await page.mouse.up();

  await layers.click({ button: 'right' });
  await context.getByRole('menuitem', { name: '复制图层', exact: true }).click();
  await expect(layers).toHaveText(['背景 副本', '背景']);
  const copyThumb = page.locator('[data-layer="背景 副本"] canvas');
  await expect(copyThumb).toHaveAttribute('height', '30');
  await expect.poll(() => sampleThumb(page, '背景 副本')).toEqual([255, 0, 0, 255]);

  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['背景']);
  await page.keyboard.press('ControlOrMeta+KeyJ');
  await expect(layers).toHaveText(['背景 副本', '背景']);
  await expect
    .poll(() => copyThumb.evaluate((canvas: HTMLCanvasElement) => canvas.height))
    .toBeLessThan(30);
  await expect.poll(() => sampleThumb(page, '背景 副本')).toEqual([255, 0, 0, 255]);

  await panel.getByRole('button', { name: '创建新图层' }).click();
  await page.locator('[data-layer="背景"]').click({ button: 'right' });
  await context.getByRole('menuitem', { name: '置顶' }).click();
  await expect(layers).toHaveText(['背景', '图层 1', '背景 副本']);

  await panel.getByRole('button', { name: '面板菜单' }).click();
  const panelMenu = page.getByRole('menu', { name: '面板菜单' });
  await panelMenu.getByRole('menuitem', { name: '重命名图层' }).click();
  const rename = panel.getByRole('listbox').getByRole('textbox');
  await expect(rename).toBeFocused();
  await page.keyboard.type('x');
  await expect(rename).toHaveValue(/x/);
  await rename.fill('顶层');
  await rename.press('Enter');
  await expect(layers.first()).toHaveAttribute('data-layer', '顶层');
});

test('图层面板多选可批量显隐、键盘选层，Esc 取消拖排', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  const layers = panel.getByRole('listbox', { name: '图层' }).getByRole('option');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);

  await panel.getByRole('textbox', { name: '不透明度' }).focus();
  await page.keyboard.press('Tab');
  await expect(layers.nth(0)).toBeFocused();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(layers.nth(1)).toBeFocused();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(layers.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(layers.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(layers.nth(2)).toHaveAttribute('aria-selected', 'true');

  await layers.nth(0).locator('.eye').click();
  await expect(layers.nth(0).locator('.eye')).toHaveAttribute('aria-pressed', 'false');
  await expect(layers.nth(1).locator('.eye')).toHaveAttribute('aria-pressed', 'false');
  await expect(layers.nth(2).locator('.eye')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers.nth(0).locator('.eye')).toHaveAttribute('aria-pressed', 'true');

  await layers.nth(0).click();
  await layers.nth(0).press('ArrowDown');
  await expect(layers.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(layers.nth(0)).toHaveAttribute('aria-selected', 'false');

  await layers.nth(0).dblclick();
  const rename = panel.getByRole('listbox').getByRole('textbox');
  await rename.fill('这是一个非常非常长的图层名称用于提示');
  await rename.press('Enter');
  await expect(layers.nth(0).locator('.name')).toHaveAttribute(
    'title',
    '这是一个非常非常长的图层名称用于提示',
  );

  const top = await layers.nth(0).boundingBox();
  const mid = await layers.nth(1).boundingBox();
  expect(top && mid).toBeTruthy();
  await page.mouse.move(top!.x + 40, top!.y + 8);
  await page.mouse.down();
  await page.mouse.move(mid!.x + 40, mid!.y + 8, { steps: 6 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(layers).toHaveText(['这是一个非常非常长的图层名称用于提示', '图层 1', '背景']);
});

test('非连续多选可从位于最上层的图层菜单置顶，一次撤销恢复顺序', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  const layers = panel.getByRole('listbox').getByRole('option');
  await layers
    .last()
    .locator('.name')
    .click({ modifiers: ['ControlOrMeta'] });
  await layers.first().locator('.name').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '置顶' }).click();
  await expect(layers).toHaveText(['图层 2', '背景', '图层 1']);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
});

test('长列表拖排会自动滚动，取消后可以重新拖动整组选中层', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  for (let i = 0; i < 24; i++) await create.click();
  const list = panel.getByRole('listbox');
  const layers = list.getByRole('option');
  const initial = await layers.allTextContents();
  await layers
    .nth(1)
    .locator('.name')
    .click({ modifiers: ['Shift'] });
  await expect(list.locator('[aria-selected="true"]')).toHaveCount(2);

  async function dragToBottom() {
    await list.evaluate((el) => {
      el.scrollTop = 0;
      el.addEventListener(
        'pointerdown',
        (event) => {
          el.dataset.testPointerId = String((event as PointerEvent).pointerId);
        },
        { once: true },
      );
    });
    const top = (await layers.first().boundingBox())!;
    const box = (await list.boundingBox())!;
    await page.mouse.move(top.x + 85, top.y + top.height / 2);
    await page.mouse.down();
    await page.mouse.move(top.x + 85, box.y + box.height - 3, { steps: 8 });
    await expect
      .poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeLessThan(1);
  }

  await dragToBottom();
  await list.evaluate((el) => {
    window.dispatchEvent(
      new PointerEvent('pointercancel', { pointerId: Number(el.dataset.testPointerId) }),
    );
  });
  await page.mouse.up();
  await expect(layers).toHaveText(initial);

  await dragToBottom();
  await page.mouse.up();
  await expect(layers).toHaveText([...initial.slice(2), ...initial.slice(0, 2)]);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(initial);
});

test('移动工具可输入图层原点，多选时禁用，吸附默认开启', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 64, height: 64 });
  await setZoom(page, 100);

  const snap = page.getByRole('checkbox', { name: '吸附' });
  const x = page.getByRole('textbox', { name: 'X:' });
  const y = page.getByRole('textbox', { name: 'Y:' });
  await expect(snap).toBeChecked();
  await expect(x).toHaveValue('0');
  await expect(y).toHaveValue('0');

  await x.fill('12');
  await x.press('Enter');
  await expect(x).toHaveValue('12');
  await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '撤销 移动' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(x).toHaveValue('0');

  await page.getByRole('region', { name: '画布' }).focus();
  await page.keyboard.press('ControlOrMeta+KeyA');
  await expect(x).toBeDisabled();
  await expect(y).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+KeyD');
  await expect(x).toBeEnabled();

  await page.getByRole('button', { name: '创建新图层' }).click();
  const list = page.getByRole('listbox', { name: '图层' });
  await list
    .getByRole('option')
    .nth(1)
    .locator('.name')
    .click({ modifiers: ['Shift'] });
  await expect(x).toBeDisabled();
  await expect(y).toBeDisabled();
  await expect(snap).toBeChecked();
});

test('锁定图层后不能填充或删除，显隐可切换，撤销后解锁', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);

  const panel = page.getByRole('region', { name: '图层' });
  await panel.getByRole('button', { name: '创建新图层' }).click();
  const layers = panel.getByRole('listbox', { name: '图层' }).getByRole('option');
  const top = layers.first();
  await top.getByRole('button', { name: '锁定/解锁图层' }).click();
  await expect(top.getByRole('button', { name: '锁定/解锁图层' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await setPickerColor(page, 'ff0000');
  await page.getByLabel('画布').focus();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([255, 255, 255]);

  await expect(panel.getByRole('button', { name: '删除图层' })).toBeDisabled();
  await page.getByRole('menubar').getByRole('menuitem', { name: '图层', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /向下合并/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Escape');

  await top.getByRole('button', { name: '指示图层可见性' }).click();
  await expect(top.getByRole('button', { name: '指示图层可见性' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(top.getByRole('button', { name: '指示图层可见性' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(top.getByRole('button', { name: '锁定/解锁图层' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByLabel('画布').focus();
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => sampleCenterRgb(page)).toEqual([255, 0, 0]);
});

test('拖排可跨过锁定层，包含锁定层时不显示插入线', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  const list = panel.getByRole('listbox');
  const layers = list.getByRole('option');
  const lock = (name: string) =>
    layers.filter({ hasText: name }).getByRole('button', { name: '锁定/解锁图层' });
  await lock('背景').click();

  async function dragToBottom() {
    const source = (await layers.first().locator('.name').boundingBox())!;
    const bottom = (await layers.last().boundingBox())!;
    await page.mouse.move(source.x + 4, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + 4, bottom.y + bottom.height - 2, { steps: 6 });
  }

  await dragToBottom();
  await expect(list.locator('.drop-after')).toHaveCount(1);
  await page.mouse.up();
  await expect(layers).toHaveText(['图层 1', '背景', '图层 2']);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);

  await layers
    .last()
    .locator('.name')
    .click({ modifiers: ['ControlOrMeta'] });
  await expect(list.locator('[aria-selected="true"]')).toHaveCount(2);
  await dragToBottom();
  await expect(list.locator('.drop-before, .drop-after')).toHaveCount(0);
  await page.mouse.up();
  await expect(layers).toHaveText(['图层 2', '图层 1', '背景']);
});

test('移动吸附同步预览坐标并显示参考线，关掉后按实际位移移动', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 64, height: 64 });
  await setZoom(page, 100);
  const x = page.getByRole('textbox', { name: 'X:' });
  const y = page.getByRole('textbox', { name: 'Y:' });
  await x.fill('12');
  await x.press('Enter');
  await y.fill('14');
  await y.press('Enter');

  const canvas = page.getByRole('region', { name: '画布' });
  const overlay = canvas.locator('canvas.overlay');
  const hasGuide = () =>
    overlay.evaluate((el: HTMLCanvasElement) => {
      const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
      return pixels.some((value, i) => i % 4 === 3 && value > 0);
    });
  const bounds = (await canvas.boundingBox())!;
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const drag = async () => {
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x - 9, center.y - 11);
  };

  await drag();
  await expect(x).toHaveValue('0');
  await expect(y).toHaveValue('0');
  await expect.poll(hasGuide).toBe(true);
  await page.mouse.up();
  await expect.poll(hasGuide).toBe(false);
  await expect(x).toHaveValue('0');
  await expect(y).toHaveValue('0');
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(x).toHaveValue('12');
  await expect(y).toHaveValue('14');

  await page.getByRole('checkbox', { name: '吸附' }).uncheck();
  await drag();
  await expect(x).toHaveValue('3');
  await expect(y).toHaveValue('3');
  await expect.poll(hasGuide).toBe(false);
  await page.mouse.up();
  await expect(x).toHaveValue('3');
  await expect(y).toHaveValue('3');
});

test('图层组创建后折叠不改画面，隐藏再显示保留成员显隐，并可一步撤销', async ({
  page,
  releaseUrl,
}) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  await setZoom(page, 100);
  const canvas = page.getByRole('region', { name: '画布' });
  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  await setPickerColor(page, '000000');
  await canvas.focus();
  await page.keyboard.press('Alt+Backspace');
  const list = panel.getByRole('listbox', { name: '图层' });
  const options = list.getByRole('option');
  await expect(options).toHaveText(['图层 2', '图层 1', '背景']);
  await options.nth(0).click();
  await options.nth(1).click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+KeyG');
  await expect(options.first()).toHaveText('组 1');
  const before = await sampleCenterRgb(page);
  await list.getByRole('button', { name: '折叠/展开组' }).click();
  await expect(options).toHaveText(['组 1', '背景']);
  await expect.poll(() => sampleCenterRgb(page)).toEqual(before);
  await list.getByRole('button', { name: '指示组可见性' }).click();
  await expect.poll(() => sampleCenterRgb(page)).not.toEqual(before);
  await list.getByRole('button', { name: '指示组可见性' }).click();
  await expect.poll(() => sampleCenterRgb(page)).toEqual(before);
  await page.keyboard.press('Shift+ControlOrMeta+KeyG');
  await expect(options).toHaveText(['图层 2', '图层 1', '背景']);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(options.first()).toHaveText('组 1');
});

test('展开的图层组只提示有效拖放位置，组内重排和键盘范围选择同步更新', async ({
  page,
  releaseUrl,
}) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.getByRole('region', { name: '图层' });
  const create = panel.getByRole('button', { name: '创建新图层' });
  for (let i = 0; i < 3; i++) await create.click();
  const list = panel.getByRole('listbox', { name: '图层' });
  const options = list.getByRole('option');
  const row = (name: string) => options.filter({ hasText: name });
  await row('图层 2').locator('.name').click();
  await row('图层 1')
    .locator('.name')
    .click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+KeyG');
  const initial = ['图层 3', '组 1', '图层 2', '图层 1', '背景'];
  await expect(options).toHaveText(initial);

  async function dragAboveLayer2(name: string) {
    const source = (await row(name).locator('.name').boundingBox())!;
    const target = (await row('图层 2').boundingBox())!;
    await page.mouse.move(source.x + 5, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + 5, target.y + target.height / 4, { steps: 5 });
  }

  await dragAboveLayer2('图层 3');
  await expect(row('图层 3')).toHaveClass(/dragging/);
  await expect(list.locator('.drop-before, .drop-after')).toHaveCount(0);
  await page.mouse.up();
  await expect(options).toHaveText(initial);

  await dragAboveLayer2('图层 1');
  await expect(row('图层 2')).toHaveClass(/drop-before/);
  await page.mouse.up();
  await expect(options).toHaveText(['图层 3', '组 1', '图层 1', '图层 2', '背景']);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(options).toHaveText(initial);

  await row('图层 3').locator('.name').click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(list.locator('[aria-selected="true"]')).toHaveText(['图层 3', '图层 2']);
});

test('连续显隐一步撤销，独显恢复原状态，缩略图载入选区保留活动层', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.locator('.layers-panel');
  const create = panel.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  const eyes = panel.locator('.eye');
  await eyes.first().dragTo(eyes.last());
  await expect(panel.locator('.eye[aria-pressed=false]')).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(panel.locator('.eye[aria-pressed=true]')).toHaveCount(3);
  await eyes.nth(1).click();
  await eyes.first().click({ modifiers: ['Alt'] });
  await expect(eyes.last()).toHaveAttribute('aria-pressed', 'false');
  await eyes.first().click({ modifiers: ['Alt'] });
  await expect(eyes.last()).toHaveAttribute('aria-pressed', 'true');
  await expect(eyes.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await panel
    .locator('.thumb-btn')
    .last()
    .click({ modifiers: ['ControlOrMeta'] });
  await expect(panel.locator('.layer-row.active')).toHaveText('图层 2');
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(eyes.nth(1)).toHaveAttribute('aria-pressed', 'false');
});

test('拖到组标题加入组，拖出和 Alt 复制可以各自撤销', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.locator('.layers-panel');
  const create = panel.getByRole('button', { name: '创建新图层' });
  await create.click();
  await create.click();
  const row = panel.locator('.layer-row');
  await row.nth(1).locator('.name').click();
  await page.keyboard.press('ControlOrMeta+KeyG');
  await row.first().locator('.name').dragTo(panel.locator('.group'));
  await expect(panel.locator('.layer-row.nested')).toHaveCount(2);
  await panel
    .locator('.layer-row.nested')
    .first()
    .locator('.name')
    .dragTo(row.last(), { targetPosition: { x: 80, y: 30 } });
  await expect(panel.locator('.layer-row.nested')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(panel.locator('.layer-row.nested')).toHaveCount(2);
  await page.keyboard.down('Alt');
  await row.last().locator('.name').dragTo(panel.locator('.group'));
  await page.keyboard.up('Alt');
  await expect(panel.locator('.layer-row.nested')).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(panel.locator('.layer-row.nested')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(panel.locator('.layer-row.nested')).toHaveCount(1);
});

test('图层查找、连续改名、缩略图大小与蒙版入口', async ({ page, releaseUrl }) => {
  await page.goto(releaseUrl.href);
  await createDocument(page, { width: 32, height: 32 });
  const panel = page.locator('.layers-panel');
  await panel.getByRole('button', { name: '创建新图层' }).click();
  await panel.getByRole('button', { name: '查找' }).click();
  const search = panel.getByRole('searchbox');
  await search.fill('背景');
  await search.press('Enter');
  await expect(panel.locator('.active.layer-row')).toHaveText('背景');
  await search.press('Escape');
  await panel.getByLabel('缩略图大小').selectOption('small');
  await expect(panel.locator('.layer-row').first()).toHaveCSS('height', '27px');
  await panel.locator('.name').first().click();
  await page.keyboard.press('F2');
  await panel.locator('.rename').fill('前景');
  await page.keyboard.press('Tab');
  await expect(panel.locator('.rename')).toHaveValue('背景');
  await page.keyboard.press('Escape');
  await page.getByLabel('画布').focus();
  await page.keyboard.press('ControlOrMeta+KeyA');
  await panel.getByRole('button', { name: '从选区创建蒙版' }).click();
  await expect(panel.locator('[data-mask-version]')).toHaveCount(1);
});
