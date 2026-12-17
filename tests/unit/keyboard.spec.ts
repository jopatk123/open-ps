import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMANDS } from '../../src/app/commands/registry';
import type { AppCommand, AppContext } from '../../src/app/commands/types';
import { createKeyDownHandler, isEditableTarget, usesArrowKeys } from '../../src/app/keyboard';
import { TOOLS } from '../../src/app/toolDefs';

function context(overrides: Partial<AppContext> = {}): AppContext {
  return {
    hasDocument: true,
    hasSelection: false,
    canUndo: false,
    canRedo: false,
    layerCount: 3,
    hasVisibleLayer: true,
    activeLayerIndex: 2,
    activeLayerIsText: false,
    activeLayerVisible: true,
    activeLayerLocked: false,
    layerBelowVisible: true,
    layerBelowLocked: false,
    hasLockedLayer: false,
    groupFocused: false,
    canGroupLayers: false,
    canUngroupLayers: false,
    canMergeDown: true,
    openDialog: () => {},
    openExport: () => {},
    startContentAwareFill: () => {},
    contentAwareFillBusy: false,
    undo: () => {},
    redo: () => {},
    newLayer: () => {},
    newAdjustment: () => {},
    duplicateLayer: () => {},
    copy: () => {},
    copyMerged: () => {},
    canRepeat: false,
    repeatEffect: () => {},
    cut: () => {},
    paste: () => {},
    newFromClipboard: () => {},
    selectAll: () => {},
    togglePanels: () => {},
    zoomIn: () => {},
    zoomOut: () => {},
    fitToWindow: () => {},
    actualPixels: () => {},
    deselect: () => {},
    invertSelection: () => {},
    clearSelectedPixels: () => {},
    fillForeground: () => {},
    mergeDown: () => {},
    mergeVisible: () => {},
    stampVisible: () => {},
    rasterizeLayer: () => {},
    groupLayers: () => {},
    ungroupLayers: () => {},
    openFilter: () => {},
    applyColorAdjust: () => {},
    startFreeTransform: () => {},
    ...overrides,
  };
}

describe('全局键盘分发', () => {
  let blocked = false;
  let isMac = false;
  let hasSelection = false;
  const setTool = vi.fn();
  const resetForeground = vi.fn();
  const setSpaceDown = vi.fn();
  const handleToolKey = vi.fn(() => false);
  const runCommand = vi.fn<(c: AppCommand) => void>();
  let handler: (e: KeyboardEvent) => void;

  function press(code: string, init: KeyboardEventInit = {}, target: HTMLElement = document.body) {
    const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
  }

  beforeEach(() => {
    blocked = false;
    isMac = false;
    hasSelection = false;
    setTool.mockReset();
    resetForeground.mockReset();
    runCommand.mockReset();
    setSpaceDown.mockReset();
    handleToolKey.mockReset();
    handleToolKey.mockReturnValue(false);
    handler = createKeyDownHandler({
      commands: COMMANDS,
      get isMac() {
        return isMac;
      },
      getContext: () => context({ hasSelection }),
      isBlocked: () => blocked,
      runCommand,
      setTool,
      resetForeground,
      setSpaceDown,
      handleToolKey,
    });
    document.addEventListener('keydown', handler);
  });

  afterEach(() => {
    document.removeEventListener('keydown', handler);
    document.body.innerHTML = '';
  });

  it('12 个字母键切换到对应工具', () => {
    for (const t of TOOLS) {
      const e = press(t.code);
      expect(setTool).toHaveBeenLastCalledWith(t.id);
      expect(e.defaultPrevented).toBe(true);
    }
    expect(setTool).toHaveBeenCalledTimes(TOOLS.length);
  });

  it('按物理键位识别，不受大小写/布局影响', () => {
    press('KeyB', { key: 'B' });
    press('KeyM', { key: 'ь' });
    expect(setTool.mock.calls).toEqual([['brush'], ['marquee']]);
  });

  it('文本域中 Esc / Ctrl+Enter 仍交给工具模式', () => {
    handleToolKey.mockReturnValue(true);
    const textarea = document.createElement('textarea');
    document.body.append(textarea);
    expect(press('KeyB', {}, textarea).defaultPrevented).toBe(false);
    expect(setTool).not.toHaveBeenCalled();
    expect(press('Escape', {}, textarea).defaultPrevented).toBe(true);
    expect(press('Enter', { ctrlKey: true }, textarea).defaultPrevented).toBe(true);
    expect(handleToolKey).toHaveBeenCalledTimes(2);
  });

  it('在输入框、文本域、下拉框、可编辑区域中打字不会切换工具', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    document.body.append(input, textarea, select, editable);
    for (const el of [input, textarea, select, editable]) press('KeyB', {}, el);
    expect(setTool).not.toHaveBeenCalled();
  });

  it('复选框获得焦点时字母键仍可切换工具', () => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    document.body.append(checkbox);
    press('KeyT', {}, checkbox);
    expect(setTool).toHaveBeenCalledWith('text');
  });

  it('输入法组字时忽略', () => {
    press('KeyB', { isComposing: true });
    expect(setTool).not.toHaveBeenCalled();
  });

  it('带修饰键时不切换工具', () => {
    press('KeyB', { shiftKey: true });
    press('KeyB', { altKey: true });
    press('KeyV', { ctrlKey: true });
    press('KeyB', { metaKey: true });
    expect(setTool).not.toHaveBeenCalled();
  });

  it('Enter / Esc 优先交给进行中的工具模式（裁剪）', () => {
    handleToolKey.mockReturnValue(true);
    const enter = press('Enter');
    const esc = press('Escape');
    expect(enter.defaultPrevented).toBe(true);
    expect(esc.defaultPrevented).toBe(true);
    expect(handleToolKey).toHaveBeenCalledTimes(2);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('Ctrl+Enter 与 Backspace 在命令之前交给钢笔模式', () => {
    handleToolKey.mockReturnValue(true);
    const enter = press('Enter', { ctrlKey: true });
    const backspace = press('Backspace');
    expect(enter.defaultPrevented).toBe(true);
    expect(backspace.defaultPrevented).toBe(true);
    expect(handleToolKey).toHaveBeenCalledTimes(2);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('钢笔未处理 Backspace 时仍可清除选区', () => {
    hasSelection = true;
    press('Backspace');
    expect(runCommand.mock.calls[0]?.[0].id).toBe('edit.clear');
  });

  it.each(['Backspace', 'Delete'])('删完锚点后的 %s 重复事件不会执行清除命令', (key) => {
    hasSelection = true;
    handleToolKey.mockReturnValueOnce(true);
    press(key);
    expect(press(key, { repeat: true }).defaultPrevented).toBe(true);
    expect(runCommand).not.toHaveBeenCalled();
    press(key);
    expect(runCommand.mock.calls[0]?.[0].id).toBe('edit.clear');
  });

  it('工具键（如括号、方向键）在字母切换之前交给当前工具', () => {
    handleToolKey.mockReturnValue(true);
    const e = press('BracketRight');
    expect(e.defaultPrevented).toBe(true);
    expect(handleToolKey).toHaveBeenCalled();
    expect(setTool).not.toHaveBeenCalled();
  });

  it('系统修饰键组合不触发画布微移或画笔调整', () => {
    handleToolKey.mockReturnValue(true);
    expect(press('ArrowLeft', { altKey: true }).defaultPrevented).toBe(false);
    expect(press('BracketLeft', { metaKey: true }).defaultPrevented).toBe(false);
    expect(press('ArrowRight', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(handleToolKey).not.toHaveBeenCalled();
    expect(press('ArrowLeft', { shiftKey: true }).defaultPrevented).toBe(true);
  });

  it('图层列表上的方向键不交给移动工具', () => {
    handleToolKey.mockReturnValue(true);
    const list = document.createElement('ul');
    list.setAttribute('role', 'listbox');
    const row = document.createElement('li');
    row.setAttribute('role', 'option');
    list.append(row);
    document.body.append(list);
    const e = press('ArrowDown', { shiftKey: true }, row);
    expect(handleToolKey).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
    expect(press('BracketRight', {}, row).defaultPrevented).toBe(true);
    expect(handleToolKey).toHaveBeenCalledOnce();
  });

  it('滑杆上的方向键不交给移动工具', () => {
    handleToolKey.mockReturnValue(true);
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.setAttribute('role', 'slider');
    document.body.append(slider);
    const e = press('ArrowLeft', {}, slider);
    expect(handleToolKey).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });

  it('D 复位拾色器', () => {
    press('KeyD');
    expect(resetForeground).toHaveBeenCalledTimes(1);
    expect(setTool).not.toHaveBeenCalled();
  });

  it('空格在画布上启用抓手，在按钮上保留原生键盘操作', () => {
    const button = document.createElement('button');
    document.body.append(button);
    expect(press('Space', {}, button).defaultPrevented).toBe(false);
    expect(setSpaceDown).not.toHaveBeenCalled();
    expect(press('Space').defaultPrevented).toBe(true);
    expect(setSpaceDown).toHaveBeenCalledWith(true);
  });

  it('对话框或菜单打开时不处理', () => {
    blocked = true;
    press('KeyB');
    press('KeyO', { ctrlKey: true });
    expect(setTool).not.toHaveBeenCalled();
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('Ctrl+= / Ctrl+- / Ctrl+0 触发视口命令并阻止页面缩放', () => {
    const zoomIn = press('Equal', { ctrlKey: true });
    const zoomOut = press('Minus', { ctrlKey: true });
    const fit = press('Digit0', { ctrlKey: true });
    const actual = press('Digit0', { ctrlKey: true, altKey: true });
    expect([zoomIn, zoomOut, fit, actual].every((e) => e.defaultPrevented)).toBe(true);
    expect(runCommand.mock.calls.map((c) => c[0].id)).toEqual([
      'view.zoomIn',
      'view.zoomOut',
      'view.fitToWindow',
      'view.actualPixels',
    ]);
  });

  it('匹配命令快捷键并阻止浏览器默认行为', () => {
    const e = press('KeyO', { ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(runCommand.mock.calls[0]?.[0].id).toBe('file.open');

    press('KeyN', { ctrlKey: true, altKey: true });
    expect(runCommand.mock.calls[1]?.[0].id).toBe('file.new');

    press('KeyS', { ctrlKey: true });
    press('KeyS', { ctrlKey: true, shiftKey: true });
    expect(runCommand.mock.calls.slice(2).map((c) => c[0].id)).toEqual([
      'file.export',
      'file.export',
    ]);
  });

  it('禁用的命令仍阻止默认行为但不执行（如无选区时 Ctrl+D）', () => {
    const e = press('KeyD', { ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(runCommand).not.toHaveBeenCalled();
    expect(resetForeground).not.toHaveBeenCalled();
  });

  it('macOS 上 ⌘ 代替 Ctrl', () => {
    isMac = true;
    press('KeyO', { metaKey: true });
    expect(runCommand.mock.calls[0]?.[0].id).toBe('file.open');
  });

  it('Ctrl+A / Ctrl+C / Ctrl+X 执行命令；Ctrl+V 交给原生 paste', () => {
    const a = press('KeyA', { ctrlKey: true });
    const c = press('KeyC', { ctrlKey: true });
    const x = press('KeyX', { ctrlKey: true });
    const v = press('KeyV', { ctrlKey: true });
    expect([a, c, x].every((e) => e.defaultPrevented)).toBe(true);
    expect(v.defaultPrevented).toBe(false);
    expect(runCommand.mock.calls.map((call) => call[0].id)).toEqual([
      'select.all',
      'edit.copy',
      'edit.cut',
    ]);
  });

  it('Tab 在画布上切换一次面板，其他位置保留焦点导航', () => {
    const canvas = document.createElement('section');
    canvas.className = 'canvas-host';
    document.body.append(canvas);
    const tab = press('Tab', {}, canvas);
    expect(tab.defaultPrevented).toBe(true);
    expect(runCommand.mock.calls[0]?.[0].id).toBe('view.togglePanels');
    runCommand.mockReset();
    expect(press('Tab', { repeat: true }, canvas).defaultPrevented).toBe(true);
    expect(press('Tab', { shiftKey: true }, canvas).defaultPrevented).toBe(false);
    expect(press('Tab').defaultPrevented).toBe(false);
    const input = document.createElement('input');
    const button = document.createElement('button');
    document.body.append(input, button);
    expect(press('Tab', {}, button).defaultPrevented).toBe(false);
    expect(press('Tab', {}, input).defaultPrevented).toBe(false);
    expect(press('KeyA', { ctrlKey: true }, input).defaultPrevented).toBe(false);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('isEditableTarget', () => {
    const text = document.createElement('input');
    const range = document.createElement('input');
    range.type = 'range';
    expect(isEditableTarget(text)).toBe(true);
    expect(isEditableTarget(range)).toBe(false);
    expect(usesArrowKeys(range)).toBe(true);
    expect(usesArrowKeys(text)).toBe(false);
    expect(isEditableTarget(document.createElement('button'))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
