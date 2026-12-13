import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useShellStore } from '../../src/app/stores/shell';

describe('shell store（工具与拾色器）', () => {
  let s: ReturnType<typeof useShellStore>;

  beforeEach(() => {
    setActivePinia(createPinia());
    s = useShellStore();
  });

  it('默认移动工具、白色拾色器、自动选择开启；D 复位', () => {
    expect(s.activeToolId).toBe('move');
    expect(s.toolOptions.move.autoSelect).toBe(true);
    expect(s.toolOptions.move.snap).toBe(true);
    expect(s.foregroundColor).toBe('#ffffff');
    s.setForeground('#ff0000');
    s.resetForeground();
    expect(s.foregroundColor).toBe('#ffffff');
  });

  it('最近颜色去重置顶，收藏满时保留原有收藏', () => {
    for (let i = 0; i < 16; i++) {
      const hex = '#' + i.toString(16).repeat(6);
      s.rememberColor(hex);
      s.toggleFavorite(hex);
    }
    s.rememberColor('#333333');
    expect(s.recentColors).toHaveLength(15);
    expect(s.recentColors.slice(0, 2)).toEqual(['#333333', '#ffffff']);
    expect(s.recentColors).not.toContain('#000000');
    expect(s.favoriteColors).toHaveLength(15);
    expect(s.favoriteColors).not.toContain('#ffffff');
    s.toggleFavorite('#333333');
    expect(s.favoriteColors).not.toContain('#333333');
  });

  it('[ ] 在仿制工具下调仿制笔尖，不改画笔', () => {
    s.setTool('clone');
    s.adjustBrush(5, -10);
    expect(s.toolOptions.clone.size).toBe(25);
    expect(s.toolOptions.clone.hardness).toBe(90);
    expect(s.toolOptions.brush.size).toBe(20);
    expect(s.toolOptions.brush.hardness).toBe(100);
  });
});
