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
  clear(): Promise<void>;
}

const DB_NAME = 'open-ps-drafts';
const STORE = 'drafts';
const DB_VERSION = 1;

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
  const existing = timers.get(id);
  if (existing) clearTimeout(existing);
  if (!doc.dirty) {
    timers.delete(id);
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

export async function flushDrafts(store: WorkspaceHost): Promise<void> {
  if (!enabled) return;
  const ids = [...store.documents.keys()];
  for (const id of ids) {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    await saveDraft(store, id);
  }
}

export async function onDocumentClosed(doc: Document): Promise<void> {
  const timer = timers.get(doc.id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(doc.id);
  }
  if (!enabled) return;
  if (doc.dirty) await writeDraft(doc);
  else await forgetDraft(doc.id);
}

export async function forgetDraft(id: DocumentId): Promise<void> {
  try {
    await backend.delete(id);
  } catch {
    // IndexedDB 不可用或隐私模式。
  }
}

export async function promptRestoreDrafts(store: WorkspaceHost): Promise<void> {
  if (!enabled) return;
  let records: DraftRecord[] = [];
  try {
    records = await backend.list();
  } catch {
    return;
  }
  if (records.length === 0) return;
  records.sort((a, b) => a.updatedAt - b.updatedAt);
  const ui = useUiStore();
  ui.askConfirm({
    title: S.drafts.title,
    message: S.drafts.restore(records.length),
    onOk: () => {
      void restoreRecords(store, records);
    },
    onCancel: () => {
      void backend.clear();
    },
  });
}

async function restoreRecords(store: WorkspaceHost, records: DraftRecord[]): Promise<void> {
  const ui = useUiStore();
  for (const record of records) {
    try {
      const doc = markRaw(await importOpsBytes(new Uint8Array(record.bytes), `${record.name}.ops`));
      doc.markUnsaved();
      store.attachDocument(doc);
      await forgetDraft(record.documentId);
    } catch {
      ui.showToast(S.drafts.restoreFailed(record.name));
    }
  }
}

async function saveDraft(store: WorkspaceHost, id: DocumentId): Promise<void> {
  const doc = store.documents.get(id);
  if (!doc) return;
  if (!doc.dirty) {
    await forgetDraft(id);
    return;
  }
  await writeDraft(doc);
}

async function writeDraft(doc: Document): Promise<void> {
  const pending = inflight.get(doc.id);
  if (pending) await pending;
  const task = (async () => {
    try {
      const bytes = await encodeOps(doc);
      await backend.put({
        documentId: doc.id,
        name: doc.name,
        updatedAt: Date.now(),
        bytes: toArrayBuffer(bytes),
      });
      await evictOld();
    } catch {
      // 配额或隐私模式失败时不影响编辑。
    }
  })();
  inflight.set(doc.id, task);
  try {
    await task;
  } finally {
    if (inflight.get(doc.id) === task) inflight.delete(doc.id);
  }
}

async function evictOld(): Promise<void> {
  const all = await backend.list();
  if (all.length <= MAX_DRAFTS) return;
  all.sort((a, b) => a.updatedAt - b.updatedAt);
  const extra = all.length - MAX_DRAFTS;
  for (let i = 0; i < extra; i++) {
    const id = all[i]?.documentId;
    if (id) await backend.delete(id);
  }
}

function indexedDbBackend(): DraftBackend {
  return {
    async list() {
      const db = await openDb();
      if (!db) return [];
      return new Promise((resolve, reject) => {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
        req.onsuccess = () => resolve((req.result as DraftRecord[]) ?? []);
        req.onerror = () => reject(req.error);
      });
    },
    async put(record) {
      const db = await openDb();
      if (!db) return;
      await new Promise<void>((resolve, reject) => {
        const req = db.transaction(STORE, 'readwrite').objectStore(STORE).put(record);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    },
    async delete(id) {
      const db = await openDb();
      if (!db) return;
      await new Promise<void>((resolve, reject) => {
        const req = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    },
    async clear() {
      const db = await openDb();
      if (!db) return;
      await new Promise<void>((resolve, reject) => {
        const req = db.transaction(STORE, 'readwrite').objectStore(STORE).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    },
  };
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'documentId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
