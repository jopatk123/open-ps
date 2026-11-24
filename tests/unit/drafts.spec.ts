import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_DRAFTS,
  enableDraftAutosave,
  flushDrafts,
  promptRestoreDrafts,
  resetDraftsForTests,
  scheduleDraft,
  setDraftBackend,
  type DraftBackend,
  type DraftRecord,
} from '../../src/app/drafts';
import { useUiStore } from '../../src/app/stores/ui';
import { useWorkspaceStore } from '../../src/app/stores/workspace';
import { createDocument } from '../../src/document/createDocument';
import { encodeOps } from '../../src/export/encodeOps';

function memoryBackend(seed: DraftRecord[] = []): DraftBackend {
  const map = new Map<string, DraftRecord>();
  for (const record of seed) map.set(record.documentId, record);
  return {
    async list() {
      return [...map.values()].map((r) => ({ ...r, bytes: r.bytes.slice(0) }));
    },
    async put(record) {
      map.set(record.documentId, { ...record, bytes: record.bytes.slice(0) });
    },
    async delete(id) {
      map.delete(id);
    },
    async clear() {
      map.clear();
    },
  };
}

function dirtiedStore(name: string, width = 4, height = 4) {
  const store = useWorkspaceStore();
  store.createNewDocument({
    name,
    width,
    height,
    background: 'white',
    foregroundHex: '#000000',
  });
  const doc = store.activeDocument()!;
  doc.execute({
    label: '测试',
    byteSize: 1,
    apply() {},
    revert() {},
  });
  return { store, doc };
}

describe('本地草稿', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetDraftsForTests(memoryBackend());
    enableDraftAutosave();
  });

  afterEach(() => {
    resetDraftsForTests();
  });

  it('变脏后 flush 写入，保存后删除', async () => {
    const backend = memoryBackend();
    setDraftBackend(backend);
    const { store, doc } = dirtiedStore('草稿');
    scheduleDraft(store, doc);
    expect(await backend.list()).toHaveLength(0);
    await flushDrafts(store);
    expect((await backend.list())[0]?.name).toBe('草稿');

    store.confirmExport({
      documentId: doc.id,
      revision: doc.history.contentRevision,
      format: 'ops',
      blob: new Blob(),
    });
    expect(await backend.list()).toHaveLength(0);
  });

  it('超过上限时淘汰最旧草稿', async () => {
    const old = new ArrayBuffer(4);
    const seed: DraftRecord[] = [];
    for (let i = 0; i < MAX_DRAFTS; i++) {
      seed.push({
        documentId: `old-${i}`,
        name: `旧${i}`,
        updatedAt: i + 1,
        bytes: old.slice(0),
      });
    }
    const backend = memoryBackend(seed);
    setDraftBackend(backend);
    const { store } = dirtiedStore('新', 2, 2);
    await flushDrafts(store);
    const names = (await backend.list()).map((r) => r.name).sort();
    expect(names).toContain('新');
    expect(names).not.toContain('旧0');
    expect((await backend.list()).length).toBe(MAX_DRAFTS);
  });

  it('启动时可确认恢复草稿', async () => {
    const doc = createDocument({
      name: '昨晚',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: { r: 9, g: 9, b: 9, a: 255 },
    });
    const bytes = await encodeOps(doc);
    const backend = memoryBackend([
      {
        documentId: 'gone',
        name: '昨晚',
        updatedAt: 1,
        bytes: bytes.slice().buffer,
      },
    ]);
    setDraftBackend(backend);
    const store = useWorkspaceStore();
    await promptRestoreDrafts(store);
    const ui = useUiStore();
    expect(ui.confirm?.title).toBe('恢复草稿');
    ui.acceptConfirm();
    await vi.waitFor(() => expect(store.summaries).toHaveLength(1));
    expect(store.summaries.map((t) => t.name)).toEqual(['昨晚']);
    expect(store.activeSummary?.dirty).toBe(true);
    expect(await backend.list()).toHaveLength(0);
  });
});
