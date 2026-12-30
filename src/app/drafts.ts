import { markRaw } from 'vue';
import type { Document } from '../document/Document';
import type { DocumentId } from '../lib/id';
import { toArrayBuffer } from '../export/bytes';
import { encodeOps } from '../export/encodeOps';
import { importOpsBytes } from '../export/importOps';
import { S } from './strings';
import { useUiStore } from './stores/ui';
import type { WorkspaceHost } from './workspaceHost';

export const DRAFT_DEBOUNCE_MS = 5000;
export const MAX_DRAFTS = 3;

export interface DraftRecord {
  documentId: DocumentId;
  name: string;
  updatedAt: number;
  bytes: ArrayBuffer;
}

export interface DraftBackend {
  list(): Promise<DraftRecord[]>;
  put(record: DraftRecord): Promise<void>;
  delete(id: DocumentId): Promise<void>;
}

const DB_NAME = 'open-ps-drafts';
const STORE = 'drafts';
const BY_UPDATED_AT = 'updatedAt';
const DB_VERSION = 2;

let enabled = false;
let backend: DraftBackend = indexedDbBackend();
const timers = new Map<DocumentId, ReturnType<typeof setTimeout>>();
const inflight = new Map<DocumentId, Promise<void>>();

export function setDraftBackend(next: DraftBackend): void {
  backend = next;
}

export function enableDraftAutosave(): void {
  enabled = true;
}

export function disableDraftAutosave(): void {
  enabled = false;
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

export function resetDraftsForTests(next: DraftBackend = indexedDbBackend()): void {
  disableDraftAutosave();
  backend = next;
}

export function scheduleDraft(store: WorkspaceHost, doc: Document): void {
  if (!enabled) return;
  const id = doc.id;
  cancelTimer(id);
  if (!doc.dirty) {
    void forgetDraft(id);
    return;
  }
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      void saveDraft(store, id);
    }, DRAFT_DEBOUNCE_MS),
  );
}

function cancelTimer(id: DocumentId): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

export async function flushDrafts(store: WorkspaceHost): Promise<void> {
  if (!enabled) return;
  const ids = [...store.documents.keys()];
  for (const id of ids) cancelTimer(id);
  for (const id of ids) await saveDraft(store, id);
}

export function onDocumentClosed(id: DocumentId): void {
  if (enabled) void forgetDraft(id);
}

function forgetDraft(id: DocumentId): Promise<void> {
  cancelTimer(id);
  return enqueueDraftOperation(id, (target) => target.delete(id));
}

function enqueueDraftOperation(
  id: DocumentId,
  run: (target: DraftBackend) => Promise<void>,
): Promise<void> {
  const target = backend;
  const pending = inflight.get(id) ?? Promise.resolve();
  const task = pending
    .then(() => run(target))
    .catch(() => {
      // 配额或隐私模式失败时不影响编辑。
    })
    .finally(() => {
      if (inflight.get(id) === task) inflight.delete(id);
    });
  inflight.set(id, task);
  return task;
}

export async function promptRestoreDrafts(store: WorkspaceHost): Promise<void> {
  if (!enabled) return;
  let records: DraftRecord[];
  try {
    records = await backend.list();
  } catch {
    return;
  }
  records = records
    .filter((record) => !store.documents.has(record.documentId))
    .sort((a, b) => a.updatedAt - b.updatedAt);
  if (records.length === 0) return;
  const ui = useUiStore();
  ui.askConfirm({
    title: S.drafts.title,
    message: S.drafts.restore(records.length),
    onOk: () => {
      void restoreRecords(store, records);
    },
    alternative: {
      label: S.drafts.discard,
      onSelect: () => {
        for (const record of records) void forgetDraft(record.documentId);
      },
    },
  });
}

async function restoreRecords(store: WorkspaceHost, records: DraftRecord[]): Promise<void> {
  const ui = useUiStore();
  for (const record of records) {
    try {
      const doc = markRaw(
        await importOpsBytes(new Uint8Array(record.bytes), { documentId: record.documentId }),
      );
      if (store.documents.has(doc.id)) continue;
      doc.markUnsaved();
      store.attachDocument(doc);
    } catch {
      ui.showToast(S.drafts.restoreFailed(record.name));
    }
  }
}

function saveDraft(store: WorkspaceHost, id: DocumentId): Promise<void> {
  if (!store.documents.get(id)?.dirty) return Promise.resolve();
  return enqueueDraftOperation(id, async (target) => {
    const doc = store.documents.get(id);
    if (!doc?.dirty) return;
    const updatedAt = Date.now();
    const bytes = await encodeOps(doc);
    if (!doc.dirty || store.documents.get(id) !== doc) return;
    await target.put({
      documentId: id,
      name: doc.name,
      updatedAt,
      bytes: toArrayBuffer(bytes),
    });
  });
}

function indexedDbBackend(): DraftBackend {
  return {
    async list() {
      const request = await runTransaction('readonly', (store) => store.getAll());
      return (request?.result as DraftRecord[] | undefined) ?? [];
    },
    async put(record) {
      await runTransaction('readwrite', (store) => {
        store.put(record);
        // 使用同一个事务排序并淘汰草稿，避免多标签页并发写入时删除错误的记录。
        const cursor = store.index(BY_UPDATED_AT).openKeyCursor(null, 'prev');
        let kept = 0;
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          if (++kept > MAX_DRAFTS) store.delete(entry.primaryKey);
          entry.continue();
        };
      });
    },
    async delete(id) {
      await runTransaction('readwrite', (store) => store.delete(id));
    },
  };
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => T,
): Promise<T | undefined> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, mode);
    return await new Promise<T>((resolve, reject) => {
      tx.onabort = () => reject(tx.error);
      const result = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result);
    });
  } finally {
    db.close();
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const store = db.objectStoreNames.contains(STORE)
          ? req.transaction!.objectStore(STORE)
          : db.createObjectStore(STORE, { keyPath: 'documentId' });
        store.createIndex(BY_UPDATED_AT, 'updatedAt');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
