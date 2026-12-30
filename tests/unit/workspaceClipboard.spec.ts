import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clipboardSnapshot, readSystemPixels, setClipboardSnapshot } from '../../src/app/clipboard';
import { __resetClipboardForTests } from '../../src/app/clipboardActions';
import { useUiStore } from '../../src/app/stores/ui';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { Selection } from '../../src/document/Selection';
import { MAX_SIDE } from '../../src/lib/limits';

describe('工作区剪贴板', () => {
  let s: ReturnType<typeof useWorkspaceStore>;

  beforeEach(() => {
    setActivePinia(createPinia());
    s = useWorkspaceStore();
    __resetClipboardForTests();
  });

  it('有打开文档时从剪贴板新建仍新开标签，不向当前文档粘贴', async () => {
    s.createNewDocument({
      name: '',
      width: 4,
      height: 6,
      background: 'white',
      foregroundHex: '#000000',
    });
    s.copy();
    const sourceId = s.activeDocumentId;
    expect(s.activeDocument()?.layers).toHaveLength(1);
    const created = s.createDocumentFromClipboardPixels(clipboardSnapshot()!.pixels, '');
    expect(created).toBe(true);
    expect(s.summaries).toHaveLength(2);
    expect(s.activeDocumentId).not.toBe(sourceId);
    expect(s.activeDocument()?.width).toBe(4);
    expect(s.activeDocument()?.height).toBe(6);
    expect(s.documentOf(sourceId)?.layers).toHaveLength(1);
  });

  it('剪贴板为空时返回明确原因且不建档', async () => {
    vi.stubGlobal('navigator', { clipboard: { read: async () => [] } });
    try {
      await expect(readSystemPixels()).rejects.toMatchObject({ reason: 'empty' });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(s.summaries).toHaveLength(0);
  });

  it('内部剪贴板图像尺寸超限时报告建档失败且不消耗编号', async () => {
    const width = MAX_SIDE + 1;
    setClipboardSnapshot({
      pixels: { width, height: 1, data: new Uint8ClampedArray(width * 4) },
      x: 0,
      y: 0,
      sourceDocumentId: null,
    });
    expect(s.createDocumentFromClipboardPixels(clipboardSnapshot()!.pixels, '')).toBe(false);
    expect(useUiStore().toast?.message).toContain(String(width));
    expect(s.summaries).toHaveLength(0);
    expect(s.suggestedUntitledName).toBe('未命名-1');
  });

  it('无打开文档时粘贴内部剪贴板会按图片尺寸新建', async () => {
    s.createNewDocument({
      name: '',
      width: 4,
      height: 4,
      background: 'white',
      foregroundHex: '#000000',
    });
    s.copy();
    const firstId = s.activeDocumentId;
    expect(firstId).toBeTruthy();
    s.closeDocument(firstId);
    expect(s.summaries).toHaveLength(0);
    await s.paste();
    expect(s.summaries).toHaveLength(1);
    expect(s.activeDocument()?.width).toBe(4);
    expect(s.activeDocument()?.height).toBe(4);
  });

  it('等待读取系统剪贴板时切换文档，不向新标签粘贴', async () => {
    let finishRead!: (items: ClipboardItem[]) => void;
    const promise = new Promise<ClipboardItem[]>((resolve) => {
      finishRead = resolve;
    });
    vi.stubGlobal('navigator', {
      userAgent: navigator.userAgent,
      clipboard: { read: () => promise },
    });
    try {
      const options = {
        name: '',
        width: 4,
        height: 4,
        background: 'white' as const,
        foregroundHex: '#000000',
      };
      s.createNewDocument(options);
      const source = s.activeDocument()!;
      s.copy();
      const pending = s.paste();
      s.createNewDocument(options);
      finishRead([]);
      await pending;
      expect(source.layers).toHaveLength(1);
      expect(s.activeDocument()?.layers).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('等待系统剪贴板时再次拷贝，进行中的粘贴仍使用原快照', async () => {
    let finishRead!: (items: ClipboardItem[]) => void;
    const pendingRead = new Promise<ClipboardItem[]>((resolve) => {
      finishRead = resolve;
    });
    vi.stubGlobal('navigator', {
      userAgent: navigator.userAgent,
      clipboard: { read: () => pendingRead },
    });
    try {
      s.createNewDocument({
        name: '',
        width: 4,
        height: 4,
        background: 'white',
        foregroundHex: '#000000',
      });
      const doc = s.activeDocument()!;
      doc.selection = Selection.fromRect(4, 4, { x: 1, y: 1, width: 1, height: 1 });
      s.copy();
      const pasting = s.paste();
      doc.selection = Selection.fromRect(4, 4, { x: 2, y: 2, width: 1, height: 1 });
      s.copy();
      finishRead([]);
      await pasting;
      expect(doc.activeLayer).toMatchObject({ x: 1, y: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('选区内无像素时拷贝提示且不写入剪贴板', async () => {
    s.createNewDocument({
      name: '',
      width: 4,
      height: 4,
      background: 'transparent',
      foregroundHex: '#000000',
    });
    const doc = s.activeDocument()!;
    doc.selection = Selection.fromRect(4, 4, { x: 0, y: 0, width: 1, height: 1 });
    s.copy();
    expect(useUiStore().toast?.message).toContain('没有可拷贝');
    s.closeDocument(doc.id);
    await s.paste();
    expect(useUiStore().toast?.message).toContain('剪贴板中没有图像');
    expect(s.summaries).toHaveLength(0);
  });
});
it('复制合成结果包含下层并保留画布尺寸', async () => {
  setActivePinia(createPinia());
  const w = useWorkspaceStore();
  w.createNewDocument({
    name: '',
    width: 4,
    height: 3,
    background: 'white',
    foregroundHex: '#000000',
  });
  w.createLayer();
  const { copyMerged } = await import('../../src/app/clipboardActions');
  await copyMerged(w);
  const snap = (await import('../../src/app/clipboard')).clipboardSnapshot();
  expect(snap?.pixels.width).toBe(4);
  expect(snap?.pixels.data[3]).toBe(255);
});
