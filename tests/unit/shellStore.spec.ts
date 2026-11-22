import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useShellStore } from '../../src/app/stores/shell';

describe('shell store（工具与前景色）', () => {
  let s: ReturnType<typeof useShellStore>;

  beforeEach(() => {
    setActivePinia(createPinia());
    s = useShellStore();
  });

  it('默认移动工具、黑色前景色；D 复位', () => {
    expect(s.activeToolId).toBe('move');
    s.setForeground('#ff0000');
    s.resetForeground();
    expect(s.foregroundColor).toBe('#000000');
  });
});
