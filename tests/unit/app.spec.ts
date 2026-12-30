import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import App from '../../src/app/App.vue';
import { useShellStore } from '../../src/app/stores/shell';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { readPixels } from '../../src/document/surface';

let wrapper: VueWrapper;

function key(code: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init }),
  );
  return nextTick();
}

function namedKey(keyName: string, target: EventTarget = document.activeElement ?? document.body) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }),
  );
  return nextTick();
}

function pointer(el: Element, type: string, init: PointerEventInit = {}) {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
  return nextTick();
}

const activeTool = () => wrapper.find('.tool.active').attributes('data-tool');
const dialog = () => wrapper.find('[role="dialog"]');
const dialogTitle = () => dialog().find('.title').text();

async function createDocumentViaDialog() {
  await key('KeyN', { ctrlKey: true, altKey: true });
  await namedKey('Enter');
}

beforeEach(() => {
  localStorage.removeItem('open-ps.new.recent');
  document.body.innerHTML = '';
  wrapper = mount(App, { global: { plugins: [createPinia()] }, attachTo: document.body });
});

afterEach(() => wrapper.unmount());

describe('菜单栏', () => {
  it('6 个菜单，点击打开、悬停切换、Esc 与点击外部关闭', async () => {
    const titles = wrapper.findAll('.menu-title');
    expect(titles.map((t) => t.text())).toEqual(['文件', '编辑', '图像', '图层', '选择', '特效']);

    await pointer(titles[0]!.element, 'pointerdown');
    expect(wrapper.find('.dropdown').text()).toContain('新建…');
    expect(wrapper.find('.dropdown').text()).toContain('从剪贴板新建');
    expect(wrapper.find('[data-command="file.new"] .shortcut').text()).toBe('Alt+Ctrl+N');

    await pointer(titles[1]!.element, 'pointerenter');
    expect(wrapper.find('.dropdown').attributes('aria-label')).toBe('编辑');

    await namedKey('Escape', window);
    expect(wrapper.find('.dropdown').exists()).toBe(false);

    await pointer(titles[2]!.element, 'pointerdown');
    expect(wrapper.find('.dropdown').exists()).toBe(true);
    await pointer(document.body, 'pointerdown');
    expect(wrapper.find('.dropdown').exists()).toBe(false);
  });

  it('没有打开菜单时，悬停不会打开', async () => {
    await pointer(wrapper.findAll('.menu-title')[1]!.element, 'pointerenter');
    expect(wrapper.find('.dropdown').exists()).toBe(false);
  });

  it('禁用项置灰且点击无效', async () => {
    await pointer(wrapper.findAll('.menu-title')[1]!.element, 'pointerdown');
    const fill = wrapper.find('[data-command="edit.contentAwareFill"]');
    expect(fill.classes()).toContain('disabled');
    await fill.trigger('click');
    expect(wrapper.find('.dropdown').exists()).toBe(true);
  });

  it('编辑 › 自由变换进入变换模式，Esc 取消', async () => {
    await createDocumentViaDialog();
    await pointer(wrapper.findAll('.menu-title')[1]!.element, 'pointerdown');
    await wrapper.find('[data-command="edit.freeTransform"]').trigger('click');
    expect(wrapper.find('.options-bar').attributes('data-transform-session')).toBe('1');
    expect(wrapper.find('.toast').exists()).toBe(false);
    await key('Escape');
    expect(wrapper.find('.options-bar').attributes('data-transform-session')).toBe('0');
  });

  it('切换图层后立即关闭旧图层的自由变换', async () => {
    await createDocumentViaDialog();
    const workspace = useWorkspaceStore();
    const background = workspace.activeDocument()!.activeLayerId;
    workspace.createLayer();
    await key('KeyT', { ctrlKey: true, altKey: true });
    expect(workspace.transformSession).toBe(true);
    workspace.selectLayer(background);
    expect(workspace.transformSession).toBe(false);
    expect(workspace.activeView()?.livePaint).toBeNull();
  });

  it('文件 › 新建… 打开对话框', async () => {
    await pointer(wrapper.findAll('.menu-title')[0]!.element, 'pointerdown');
    await wrapper.find('[data-command="file.new"]').trigger('click');
    expect(dialogTitle()).toBe('新建');
    expect((dialog().find('#new-name').element as HTMLInputElement).value).toBe('未命名-1');
  });

  it('新建对话框可选剪贴板并按图像创建文档', async () => {
    const workspace = useWorkspaceStore();
    workspace.createNewDocument({
      name: '',
      width: 4,
      height: 6,
      background: 'white',
      foregroundHex: '#000000',
    });
    workspace.copy();
    await pointer(wrapper.findAll('.menu-title')[0]!.element, 'pointerdown');
    await wrapper.find('[data-command="file.new"]').trigger('click');
    await dialog().find('#new-preset').setValue('clipboard');
    await flushPromises();
    await dialog().find('.details button').trigger('click');
    await flushPromises();
    expect((dialog().find('#new-width').element as HTMLInputElement).value).toBe('4');
    expect((dialog().find('#new-height').element as HTMLInputElement).value).toBe('6');
    await dialog().find('#new-resolution').setValue('300');
    await namedKey('Enter');
    await flushPromises();
    expect(workspace.activeDocument()?.resolution).toBe(300);
    expect(workspace.summaries).toHaveLength(2);
    expect(workspace.activeDocument()?.width).toBe(4);
    expect(workspace.activeDocument()?.height).toBe(6);
  });

  it('文件 › 从剪贴板新建 读取不可用时明确选择内部图像才开新标签', async () => {
    const workspace = useWorkspaceStore();
    workspace.createNewDocument({
      name: '',
      width: 4,
      height: 6,
      background: 'white',
      foregroundHex: '#000000',
    });
    workspace.copy();
    await pointer(wrapper.findAll('.menu-title')[0]!.element, 'pointerdown');
    await wrapper.find('[data-command="file.newFromClipboard"]').trigger('click');
    await flushPromises();
    expect(workspace.summaries).toHaveLength(1);
    await dialog().find('.details button').trigger('click');
    await flushPromises();
    expect(workspace.summaries).toHaveLength(2);
    expect(workspace.activeDocument()?.width).toBe(4);
    expect(workspace.activeDocument()?.height).toBe(6);
  });
});

describe('对话框', () => {
  it.each([
    [{ code: 'KeyN', ctrlKey: true, altKey: true }, '新建'],
    [{ code: 'KeyO', ctrlKey: true }, '打开'],
  ])('快捷键 %o 打开「%s」，Esc 关闭', async (init, title) => {
    await key(init.code, init);
    expect(dialogTitle()).toBe(title);
    await namedKey('Escape');
    expect(dialog().exists()).toBe(false);
  });

  it('有文档时 Alt+Ctrl+C 打开画布大小对话框', async () => {
    await createDocumentViaDialog();
    await key('KeyC', { ctrlKey: true, altKey: true });
    expect(dialogTitle()).toBe('画布大小');
    await namedKey('Escape');
    expect(dialog().exists()).toBe(false);
  });

  it('有文档时特效 › 高斯模糊打开对话框', async () => {
    await createDocumentViaDialog();
    await pointer(wrapper.findAll('.menu-title')[5]!.element, 'pointerdown');
    await wrapper.find('[data-command="effects.gaussianBlur"]').trigger('click');
    expect(dialogTitle()).toBe('高斯模糊');
    expect(dialog().find('#filter-radius').exists()).toBe(true);
    await namedKey('Escape');
    expect(dialog().exists()).toBe(false);
  });

  it('有文档时 Ctrl+U 打开色相/饱和度对话框', async () => {
    await createDocumentViaDialog();
    await key('KeyU', { ctrlKey: true });
    expect(dialogTitle()).toBe('色相/饱和度');
    expect(dialog().find('#filter-hue').exists()).toBe(true);
    await namedKey('Escape');
    expect(dialog().exists()).toBe(false);
  });

  it('有文档时 Shift+Ctrl+S 打开导出对话框', async () => {
    await createDocumentViaDialog();
    await key('KeyS', { ctrlKey: true, shiftKey: true });
    expect(dialogTitle()).toBe('导出（另存为）');
    await namedKey('Escape');
    expect(dialog().exists()).toBe(false);
  });

  it('物理尺寸建档写入文档分辨率，最近使用保留原始毫米数', async () => {
    await key('KeyN', { ctrlKey: true, altKey: true });
    await dialog().find('#new-unit').setValue('mm');
    await dialog().find('#new-resolution').setValue('300');
    await dialog().find('#new-width').setValue('21');
    await dialog().find('#new-height').setValue('29.7');
    await namedKey('Enter');
    expect(useWorkspaceStore().activeDocument()).toMatchObject({
      width: 248,
      height: 351,
      resolution: 300,
    });
    await key('KeyN', { ctrlKey: true, altKey: true });
    expect((dialog().find('#new-width').element as HTMLInputElement).value).toBe('21');
  });

  it('Enter 确定并关闭，新建文档出现标签', async () => {
    await key('KeyN', { ctrlKey: true, altKey: true });
    expect(document.activeElement?.id).toBe('new-name');
    await namedKey('Enter');
    expect(dialog().exists()).toBe(false);
    expect(wrapper.find('.tab.active .title').text()).toBe('未命名-1 @ 100% (背景, RGB/8)');
  });

  it('Ctrl+= 放大，状态栏输入可设缩放', async () => {
    await createDocumentViaDialog();
    await key('Equal', { ctrlKey: true });
    expect(wrapper.find('.tab.active .title').text()).toBe('未命名-1 @ 200% (背景, RGB/8)');
    const input = wrapper.find('.status-bar .zoom');
    await input.setValue('50');
    await input.trigger('keydown', { key: 'Enter' });
    expect(wrapper.find('.tab.active .title').text()).toBe('未命名-1 @ 50% (背景, RGB/8)');
  });

  it('确定 / 取消 按钮都只关闭', async () => {
    await key('KeyO', { ctrlKey: true });
    await dialog().find('[data-dialog-ok]').trigger('click');
    expect(dialog().exists()).toBe(false);
    await createDocumentViaDialog();
    await key('KeyS', { ctrlKey: true });
    await dialog().find('[data-dialog-cancel]').trigger('click');
    expect(dialog().exists()).toBe(false);
  });

  it('拖动标题栏移动对话框', async () => {
    await key('KeyO', { ctrlKey: true });
    const bar = dialog().find('.titlebar').element;
    await pointer(bar, 'pointerdown', { clientX: 100, clientY: 100 });
    await pointer(bar, 'pointermove', { clientX: 160, clientY: 130 });
    await pointer(bar, 'pointerup', { clientX: 160, clientY: 130 });
    expect((dialog().element as HTMLElement).style.transform).toBe('translate(60px, 30px)');
  });

  it('对话框打开时字母键不切换工具', async () => {
    await key('KeyO', { ctrlKey: true });
    await key('KeyB', {}, document.body);
    expect(activeTool()).toBe('move');
  });

  it('拾色器色块打开对话框，十六进制可修改颜色', async () => {
    await wrapper.find('.fg-swatch').trigger('click');
    expect(dialogTitle()).toBe('拾色器');
    const hex = dialog().find('.hex input');
    await hex.setValue('ff0000');
    await dialog().find('[data-dialog-ok]').trigger('click');
    expect(wrapper.find('.fg-swatch').attributes('style')).toContain('rgb(255, 0, 0)');

    await key('KeyD');
    expect(wrapper.find('.fg-swatch').attributes('style')).toContain('rgb(255, 255, 255)');
  });
});

describe('工具栏与选项栏', () => {
  it('字母键切换工具并高亮，选项栏随之变化', async () => {
    expect(activeTool()).toBe('move');
    expect(wrapper.find('.options-bar').text()).toContain('自动选择');
    expect(wrapper.find('.options-bar').text()).toContain('吸附');
    const checks = wrapper.findAll('.options-bar input[type="checkbox"]');
    expect((checks[0]!.element as HTMLInputElement).checked).toBe(true);
    expect((checks[1]!.element as HTMLInputElement).checked).toBe(true);
    await key('KeyW');
    expect(activeTool()).toBe('magicWand');
    expect(wrapper.find('.options-bar').text()).toContain('容差:');
    await key('KeyB');
    expect(wrapper.find('.options-bar').text()).toContain('硬度:');
    await key('KeyT');
    expect(wrapper.find('.options-bar').attributes('data-tool')).toBe('text');
    expect(wrapper.find('[aria-label="字符"]').exists()).toBe(true);
    await wrapper.find('[data-character="toggle"]').trigger('click');
    expect(wrapper.find('[aria-label="字符"]').exists()).toBe(false);
    await key('KeyP');
    expect(wrapper.find('.options-bar').attributes('data-tool')).toBe('pen');
    const makeSel = wrapper.find('[data-pen="make-selection"]');
    expect(makeSel.text()).toBe('建立选区');
    expect((makeSel.element as HTMLButtonElement).disabled).toBe(true);
  });

  it('悬停提示为「移动工具 (V)」格式，点击切换', async () => {
    const tools = wrapper.findAll('.tool');
    expect(tools).toHaveLength(12);
    expect(tools[0]!.attributes('title')).toBe('移动工具 (V)');
    await tools[4]!.trigger('click');
    expect(activeTool()).toBe('crop');
  });

  it('在选项栏输入框里打字不切换工具', async () => {
    await key('KeyW');
    const input = wrapper.find('.options-bar input[type="text"]').element;
    await key('KeyB', {}, input);
    expect(activeTool()).toBe('magicWand');
  });
});

describe('文档标签与图层面板', () => {
  it('新建两个文档后可切换；干净标签直接关闭', async () => {
    await createDocumentViaDialog();
    await key('KeyN', { ctrlKey: true, altKey: true });
    await dialog().find('#new-name').setValue('海报');
    await dialog().find('#new-width').setValue('1280');
    await dialog().find('#new-width').trigger('change');
    await dialog().find('#new-height').setValue('720');
    await dialog().find('#new-height').trigger('change');
    await namedKey('Enter');

    const tabs = () => wrapper.findAll('.tab');
    expect(tabs().map((t) => t.find('.title').text())).toEqual([
      '未命名-1 @ 100% (背景, RGB/8)',
      '海报 @ 100% (背景, RGB/8)',
    ]);
    await pointer(tabs()[0]!.element, 'pointerdown');
    expect(wrapper.find('.status-bar').text()).toContain('1920 × 1080 像素');
    await tabs()[0]!.find('.close').trigger('click');
    expect(tabs()).toHaveLength(1);
    expect(wrapper.find('.status-bar').text()).toContain('1280 × 720 像素');
  });

  it('在「不透明度」标签上左右拖动调整数值，松手记入一步撤销', async () => {
    await createDocumentViaDialog();
    const label = wrapper.find('.layer-props .scrub-label');
    const input = () => wrapper.find('.layer-props input.ps-input').element as HTMLInputElement;
    expect(input().value).toBe('100%');
    await pointer(label.element, 'pointerdown', { clientX: 200 });
    await pointer(label.element, 'pointermove', { clientX: 170 });
    await pointer(label.element, 'pointerup', { clientX: 170 });
    expect(input().value).toBe('70%');
    await pointer(label.element, 'pointermove', { clientX: 100 });
    expect(input().value).toBe('70%');

    await pointer(wrapper.findAll('.menu-title')[1]!.element, 'pointerdown');
    expect(wrapper.find('[data-command="edit.undo"] .label').text()).toBe('撤销 图层不透明度');
    await wrapper.find('[data-command="edit.undo"]').trigger('click');
    expect(input().value).toBe('100%');
  });

  it('Shift 点击从锚点连选图层', async () => {
    await createDocumentViaDialog();
    await wrapper.find('[aria-label="创建新图层"]').trigger('click');
    await wrapper.find('[aria-label="创建新图层"]').trigger('click');
    const rows = () => wrapper.findAll('.layer-row');
    await pointer(rows()[0]!.element, 'pointerdown');
    await pointer(window as unknown as Element, 'pointerup');
    await pointer(rows()[2]!.element, 'pointerdown', { shiftKey: true });
    await pointer(window as unknown as Element, 'pointerup');
    expect(rows().map((row) => row.classes().includes('selected'))).toEqual([true, true, true]);
  });

  it('选中、显隐、新建、删除、重命名，菜单显示撤销标签', async () => {
    await createDocumentViaDialog();
    await wrapper.find('[aria-label="创建新图层"]').trigger('click');
    const rows = () => wrapper.findAll('.layer-row');
    const rowNames = () => rows().map((r) => r.attributes('data-layer'));
    expect(rowNames()).toEqual(['图层 1', '背景']);

    await pointer(wrapper.findAll('.menu-title')[1]!.element, 'pointerdown');
    expect(wrapper.find('[data-command="edit.undo"] .label').text()).toBe('撤销 新建图层');
    await namedKey('Escape', window);

    await pointer(rows()[1]!.element, 'pointerdown');
    await pointer(window as unknown as Element, 'pointerup');
    expect(rows()[1]!.classes()).toContain('active');
    expect(wrapper.find('.tab.active .title').text()).toBe('未命名-1 @ 100% (背景, RGB/8)*');

    await rows()[1]!.find('.eye').trigger('click');
    expect(rows()[1]!.find('.eye').attributes('aria-pressed')).toBe('false');

    await wrapper.find('[aria-label="删除图层"]').trigger('click');
    expect(rowNames()).toEqual(['图层 1']);

    await rows()[0]!.find('.name').trigger('dblclick');
    await nextTick();
    const input = rows()[0]!.find('input.rename');
    expect(document.activeElement).toBe(input.element);
    await key('KeyB', {}, input.element);
    expect(activeTool()).toBe('move');
    await input.setValue('天空');
    await input.trigger('keydown', { key: 'Enter' });
    expect(rowNames()[0]).toBe('天空');
  });

  it('Ctrl+A 全选后可取消选择；Tab 隐藏工具栏与面板', async () => {
    await createDocumentViaDialog();
    await pointer(wrapper.findAll('.menu-title')[4]!.element, 'pointerdown');
    expect(wrapper.find('[data-command="select.deselect"]').classes()).toContain('disabled');
    await namedKey('Escape', window);
    await key('KeyA', { ctrlKey: true });
    await pointer(wrapper.findAll('.menu-title')[4]!.element, 'pointerdown');
    expect(wrapper.find('[data-command="select.deselect"]').classes()).not.toContain('disabled');
    await namedKey('Escape', window);
    expect(wrapper.find('.toolbar').exists()).toBe(true);
    const canvas = wrapper.get('.canvas-host').element;
    await key('Tab', {}, canvas);
    expect(wrapper.find('.app-shell').classes()).toContain('panels-hidden');
    await key('Tab', {}, canvas);
    expect(wrapper.find('.app-shell').classes()).not.toContain('panels-hidden');
  });

  it('关闭未保存标签时确认，取消则保留', async () => {
    await createDocumentViaDialog();
    await wrapper.find('[aria-label="创建新图层"]').trigger('click');
    await wrapper.find('.tab .close').trigger('click');
    expect(dialogTitle()).toBe('关闭');
    expect(dialog().text()).toContain('「未命名-1」有未保存的修改');
    await namedKey('Escape');
    expect(wrapper.findAll('.tab')).toHaveLength(1);
    await wrapper.find('.tab .close').trigger('click');
    await dialog().get('[data-discard]').trigger('click');
    expect(wrapper.findAll('.tab')).toHaveLength(0);
  });
});
it('空白工作区双击打开，建档后退出引导', async () => {
  await wrapper.get('.welcome').trigger('dblclick');
  expect(dialogTitle()).toBe('打开');
  await namedKey('Escape');
  await createDocumentViaDialog();
  expect(wrapper.find('.welcome').exists()).toBe(false);
});
it('选区提供智能填充、前景色填充和画布右键操作', async () => {
  await createDocumentViaDialog();
  await key('KeyA', { ctrlKey: true });
  const options = wrapper.get('.options-bar').text();
  expect(options).toContain('智能填充');
  expect(options).toContain('前景色填充');
  expect(options).not.toContain('填充到新图层');
  useShellStore().setForeground('#ff0000');
  const fillBtn = wrapper.findAll('.options-bar .ps-btn').find((b) => b.text() === '前景色填充');
  expect(fillBtn).toBeDefined();
  await fillBtn!.trigger('click');
  const doc = useWorkspaceStore().activeDocument()!;
  expect(doc.layers).toHaveLength(1);
  expect([
    ...readPixels(doc.activeLayer!.surface, { x: 0, y: 0, width: 1, height: 1 }).data,
  ]).toEqual([255, 0, 0, 255]);
  await wrapper.get('.canvas-host').trigger('contextmenu');
  await wrapper.get('.popup [data-command="select.deselect"]').trigger('click');
  expect(useWorkspaceStore().activeSummary?.hasSelection).toBe(false);
});
it('历史记录可以回退和重做，分支会清除旧的未来步骤', async () => {
  await createDocumentViaDialog();
  const w = useWorkspaceStore();
  w.createLayer();
  w.createLayer();
  await wrapper.get('.history-toggle').trigger('click');
  const steps = () => wrapper.findAll('.history-list button');
  await steps()[0]!.trigger('click');
  expect(w.activeSummary?.layers).toHaveLength(1);
  await steps()[2]!.trigger('click');
  expect(w.activeSummary?.layers).toHaveLength(3);
  w.undo();
  w.selectAll();
  await nextTick();
  expect(w.activeSummary?.canRedo).toBe(false);
});
it('独立折叠右侧面板并用中键关闭文档', async () => {
  await createDocumentViaDialog();
  await wrapper.get('.dock-header').trigger('click');
  expect(wrapper.get('.panel-dock').classes()).toContain('collapsed');
  await wrapper.get('.tab').trigger('auxclick', { button: 1 });
  expect(useWorkspaceStore().activeSummary).toBeUndefined();
});
it('问号打开快捷键表，状态栏提示随工具变化', async () => {
  await createDocumentViaDialog();
  await key('KeyS');
  expect(wrapper.get('.status-bar').text()).toContain('取样点');
  await namedKey('?', window);
  expect(dialogTitle()).toBe('快捷键帮助');
  expect(dialog().text()).toContain('橡皮擦工具');
});
it('双击重命名文档可撤销，从列表切换文档', async () => {
  await createDocumentViaDialog();
  await createDocumentViaDialog();
  await wrapper.get('.tab.active .title').trigger('dblclick');
  await wrapper.get('.tab input').setValue('素材');
  await wrapper.get('.tab input').trigger('keydown.enter');
  const w = useWorkspaceStore();
  expect(w.activeSummary?.name).toBe('素材');
  w.undo();
  expect(w.activeSummary?.name).toBe('未命名-2');
  await wrapper.get('.strip select').setValue(w.summaries[0]!.id);
  expect(w.activeSummary?.name).toBe('未命名-1');
});
it('本地只记住常用参数，切换界面字号不会改变文档缩放', async () => {
  await createDocumentViaDialog();
  const w = useWorkspaceStore();
  const zoom = w.activeSummary?.zoom;
  await wrapper.get('.menubar select').setValue('115');
  expect(w.activeSummary?.zoom).toBe(zoom);
  expect(JSON.parse(localStorage.getItem('open-ps.preferences.v1')!).scale).toBe(115);
  localStorage.removeItem('open-ps.preferences.v1');
});
it('右键笔刷面板可调大小，Esc 关闭', async () => {
  await createDocumentViaDialog();
  await key('KeyB');
  await wrapper.get('.canvas-host').trigger('contextmenu');
  await wrapper.get('.brush-popup input[type=range]').setValue(35);
  expect(wrapper.get('.options-bar input').element).toHaveProperty('value', '35 px');
  await namedKey('Escape');
  expect(wrapper.find('.brush-popup').exists()).toBe(false);
  localStorage.removeItem('open-ps.preferences.v1');
});
