import type { HttpMountInfo, RemoteInfo, WorkspaceBackendKind } from "../types";

export type WorkspaceRecord = {
  id: string;
  name: string;
  backend: WorkspaceBackendKind;
  lab: boolean;
  remote?: RemoteInfo;
  httpMount?: HttpMountInfo;
  handle?: FileSystemDirectoryHandle;
  permissionMode?: "read" | "readwrite";
  lastOpenedAt?: number;
};

export interface WorkspaceRegistry {
  list(): Promise<WorkspaceRecord[]>;
  get(id: string): Promise<WorkspaceRecord | undefined>;
  put(record: WorkspaceRecord): Promise<void>;
  delete(id: string): Promise<void>;
}

const DB_NAME = "gitscope-workspaces-v1";
const STORE_NAME = "workspaces";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open workspace registry"));
  });
}

export class IndexedDBWorkspaceRegistry implements WorkspaceRegistry {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db() {
    if (!this.dbPromise) this.dbPromise = openDb();
    return this.dbPromise;
  }

  async list(): Promise<WorkspaceRecord[]> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as WorkspaceRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  }

  async get(id: string): Promise<WorkspaceRecord | undefined> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as WorkspaceRecord | undefined);
      req.onerror = () => reject(req.error);
    });
  }

  async put(record: WorkspaceRecord): Promise<void> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async delete(id: string): Promise<void> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export class MemoryWorkspaceRegistry implements WorkspaceRegistry {
  private map = new Map<string, WorkspaceRecord>();

  async list(): Promise<WorkspaceRecord[]> {
    return [...this.map.values()];
  }

  async get(id: string): Promise<WorkspaceRecord | undefined> {
    return this.map.get(id);
  }

  async put(record: WorkspaceRecord): Promise<void> {
    this.map.set(record.id, { ...record });
  }

  async delete(id: string): Promise<void> {
    this.map.delete(id);
  }
}

export function createDefaultRegistry(): WorkspaceRegistry {
  if (typeof indexedDB !== "undefined") {
    return new IndexedDBWorkspaceRegistry();
  }
  return new MemoryWorkspaceRegistry();
}

/**
 * Main-thread helper: requests permission for a persisted FileSystemDirectoryHandle
 * inside a user gesture before asking the Web Worker to open it.
 */
export async function requestLocalWorkspacePermission(
  id: string,
  mode: "read" | "readwrite" = "readwrite",
): Promise<"granted" | "denied" | "prompt"> {
  const registry = createDefaultRegistry();
  const record = await registry.get(id);
  if (!record?.handle) throw new Error("Local folder handle not found.");
  const handle = record.handle as any;
  if (typeof handle.queryPermission === "function") {
    const current = await handle.queryPermission({ mode });
    if (current === "granted") return "granted";
  }
  if (typeof handle.requestPermission === "function") {
    return await handle.requestPermission({ mode });
  }
  return "granted";
}
