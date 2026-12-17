import { isEnabled } from './commands/registry';
import { matchesShortcut } from './commands/shortcut';
import type { AppCommand, AppContext } from './commands/types';
import { toolByCode, type ToolId } from './toolDefs';

export interface KeyboardDeps {
  commands: readonly AppCommand[];
  isMac: boolean;
  getContext(): AppContext;
  /** 有模态对话框或菜单打开时为 true：按键交给它们自己处理 */
  isBlocked(): boolean;
  runCommand(c: AppCommand): void;
  setTool(id: ToolId): void;
  resetForeground(): void;
  setSpaceDown?(down: boolean): void;
  setAltDown?(down: boolean): void;
  handleToolKey?(e: KeyboardEvent): boolean;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** 滑杆等用方向键改值的控件：不交给移动工具微移。 */
export function usesArrowKeys(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement && (target.type === 'range' || target.type === 'number')) {
    return true;
  }
  if (target.getAttribute('role') === 'slider') return true;
  return !!target.closest('[role="listbox"]');
}

/** 焦点是否在可输入文字的控件上（此时不触发快捷键）。 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(target.type);
  return false;
}

/**
 * 全局 keydown 分发（ARCHITECTURE §7）：
 * IME/输入框 → 忽略；对话框/菜单打开 → 交给它们；命令注册表；空格抓手；无修饰键字母 → 切换工具；`D` → 拾色器复位。
 */
export function createKeyDownHandler(deps: KeyboardDeps): (e: KeyboardEvent) => void {
  let handledDeleteKey = '';

  return (e) => {
    const deletion = e.code === 'Backspace' || e.code === 'Delete';
    if (deletion && !e.repeat) handledDeleteKey = '';
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
    if (deps.isBlocked()) return;
    const enter = e.code === 'Enter' || e.code === 'NumpadEnter';
    const primaryModifier = e.ctrlKey || e.metaKey;
    const ctrlEnter = enter && primaryModifier && !e.altKey && !e.shiftKey;
    if (isEditableTarget(e.target)) {
      if ((e.code === 'Escape' || ctrlEnter) && deps.handleToolKey?.(e)) {
        e.preventDefault();
      } else if (
        e.target instanceof HTMLSelectElement &&
        e.target.hasAttribute('data-document-history')
      ) {
        dispatchCommandShortcut(e, deps, true);
      }
      return;
    }

    const modeKey = enter || e.code === 'Escape';
    if (
      enter &&
      e.target instanceof Element &&
      e.target.closest('button, input, summary, a[href], [role="button"], [role="menuitem"]')
    ) {
      return;
    }

    const modeShortcut =
      ctrlEnter || (!primaryModifier && (enter || (e.code === 'Escape' && !e.altKey)));
    if (modeShortcut && deps.handleToolKey?.(e)) {
      e.preventDefault();
      return;
    }

    if (deletion && !primaryModifier && !e.altKey && !e.shiftKey) {
      // 锚点删完后，同一次长按仍归工具处理，避免落到清除像素命令。
      if (deps.handleToolKey?.(e)) handledDeleteKey = e.code;
      if (handledDeleteKey === e.code) {
        e.preventDefault();
        return;
      }
    }

    if (dispatchCommandShortcut(e, deps)) return;

    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      if (
        e.target instanceof Element &&
        e.target.closest('button, input, summary, [role="button"]')
      ) {
        return;
      }
      if (!deps.getContext().hasDocument) return;
      e.preventDefault();
      deps.setSpaceDown?.(true);
      return;
    }

    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      deps.setAltDown?.(true);
    }

    if (
      !modeKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !(e.code.startsWith('Arrow') && usesArrowKeys(e.target)) &&
      deps.handleToolKey?.(e)
    ) {
      e.preventDefault();
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

    const tool = toolByCode(e.code);
    if (tool) {
      e.preventDefault();
      deps.setTool(tool.id);
      return;
    }
    if (e.code === 'KeyD') {
      e.preventDefault();
      deps.resetForeground();
    }
  };
}

function dispatchCommandShortcut(
  e: KeyboardEvent,
  deps: KeyboardDeps,
  historyOnly = false,
): boolean {
  for (const c of deps.commands) {
    if (historyOnly && c.id !== 'edit.undo' && c.id !== 'edit.redo') continue;
    if (!c.shortcuts?.some((s) => matchesShortcut(e, s, deps.isMac))) continue;
    if (c.id === 'effects.repeat' && !isEnabled(c, deps.getContext())) return true;
    if (c.deferToNative) return true;
    if (c.id === 'view.togglePanels') {
      if (!(e.target instanceof Element) || !e.target.matches('.canvas-host')) return true;
      if (e.repeat) {
        e.preventDefault();
        return true;
      }
    }
    e.preventDefault();
    if (isEnabled(c, deps.getContext())) deps.runCommand(c);
    return true;
  }
  return false;
}

export function createKeyUpHandler(deps: KeyboardDeps): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.code === 'Space') deps.setSpaceDown?.(false);
    if (e.code === 'AltLeft' || e.code === 'AltRight') deps.setAltDown?.(false);
  };
}
