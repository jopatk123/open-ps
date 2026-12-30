import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
import { LayerGroup } from '../../src/document/LayerGroup';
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
      preserveProject: false,
      blob: new Blob(),
    });
    await vi.waitFor(async () => expect(await backend.list()).toHaveLength(0));
  });

  it('确认旧导出时保留最新修订的草稿', async () => {
    const backend = memoryBackend();
    setDraftBackend(backend);
    const { store, doc } = dirtiedStore('草稿');
    const revision = doc.history.contentRevision;
    doc.execute({ label: '新修改', byteSize: 1, apply() {}, revert() {} });
    await flushDrafts(store);
    store.confirmExport({
      documentId: doc.id,
      revision,
      format: 'ops',
      preserveProject: false,
      blob: new Blob(),
    });
    expect(doc.dirty).toBe(true);
    expect(await backend.list()).toHaveLength(1);
  });

  it('确认放弃后等待正在写入的草稿完成再删除', async () => {
    const backend = memoryBackend();
    const put = backend.put;
    let releaseWrite!: () => void;
    const paused = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const write = vi.spyOn(backend, 'put').mockImplementation(async (record) => {
      await paused;
      await put(record);
    });
    setDraftBackend(backend);
    const { store, doc } = dirtiedStore('将放弃');
    const flushing = flushDrafts(store);
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    store.requestCloseTab(doc.id);
    useUiStore().acceptConfirm();
    expect(store.documents.has(doc.id)).toBe(false);
    releaseWrite();
    await flushing;
    await vi.waitFor(async () => expect(await backend.list()).toHaveLength(0));
  });

  it('取消恢复不删除草稿，只有显式丢弃才删除', async () => {
    const backend = memoryBackend([
      { documentId: 'recoverable', name: '待恢复', updatedAt: 1, bytes: new ArrayBuffer(0) },
    ]);
    setDraftBackend(backend);
    const remove = vi.spyOn(backend, 'delete');
    const store = useWorkspaceStore();
    const ui = useUiStore();

    await promptRestoreDrafts(store);
    expect(ui.confirm?.title).toBe('恢复草稿');
    ui.cancelConfirm();
    expect(ui.confirm).toBeNull();
    // Let any mistakenly enqueued deletion run before checking persistence.
    await Promise.resolve();
    expect(remove).not.toHaveBeenCalled();
    expect(await backend.list()).toHaveLength(1);

    await promptRestoreDrafts(store);
    expect(ui.confirm?.alternative?.label).toBe('丢弃草稿');
    ui.chooseConfirmAlternative();
    expect(ui.confirm).toBeNull();
    await vi.waitFor(async () => expect(await backend.list()).toHaveLength(0));
    expect(remove).toHaveBeenCalledExactlyOnceWith('recoverable');
    expect(store.summaries).toHaveLength(0);
  });

  it('恢复后保留草稿直到对应修订保存', async () => {
    const doc = createDocument({
      name: '昨晚/草图',
      width: 2,
      height: 2,
      baseLayerName: '背景',
      nextLayerNumber: 1,
      fill: { r: 9, g: 9, b: 9, a: 255 },
    });
    doc.layers[0]!.locked = true;
    doc.layers[0]!.mask = new Uint8Array([0, 128, 192, 255]);
    doc.setGroups([new LayerGroup({ name: '草稿组', memberIds: [doc.activeLayerId] })]);
    const bytes = await encodeOps(doc);
    const backend = memoryBackend([
      {
        documentId: 'gone',
        name: '昨晚/草图',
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
    expect(store.summaries.map((t) => t.name)).toEqual(['昨晚/草图']);
    expect(store.activeSummary?.dirty).toBe(true);
    expect(store.activeDocumentId).toBe('gone');
    expect(await backend.list()).toHaveLength(1);
    expect(store.activeDocument()!.layers[0]!.locked).toBe(true);
    const restored = store.activeDocument()!;
    expect(restored.activeLayer?.mask).toEqual(new Uint8Array([0, 128, 192, 255]));
    expect(restored.groups[0]?.memberIds).toEqual([restored.activeLayerId]);
    expect(store.activeSummary?.editingMaskLayerId).toBeNull();
    store.confirmExport({
      documentId: restored.id,
      revision: restored.history.contentRevision,
      format: 'ops',
      preserveProject: false,
      blob: new Blob(),
    });
    await vi.waitFor(async () => expect(await backend.list()).toHaveLength(0));
  });
});
