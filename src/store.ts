import { create } from "zustand";
import type {
  CloneProgress,
  ReviewComment,
  ReviewData,
  ReviewSessionSummary,
  Snapshot,
} from "./types";
import {
  createLogger,
  getLogLevel,
  recordExternalLog,
  setLogLevel,
  summarizeValue,
  type LogLevel,
} from "./logger";

const log = createLogger("rpc");

export const isServerMode: boolean =
  import.meta.env.VITE_GITSCOPE_MODE === "server";

let seq = 0;
const requests = new Map<
  number,
  {
    method: string;
    started: number;
    resolve: (x: any) => void;
    reject: (e: Error) => void;
  }
>();

let worker: Worker | null = null;

if (!isServerMode) {
  worker = new Worker(new URL("./git.worker.ts", import.meta.url), {
    type: "module",
  });

  // Sync initial log level with worker
  worker.postMessage({ type: "setLogLevel", level: getLogLevel() });

  worker.onmessage = ({ data }) => {
    if (data?.type === "log" && data.entry) {
      recordExternalLog(data.entry);
      return;
    }
    if (data?.type === "progress") {
      useStore.getState().setProgress(data.progress || null);
      return;
    }
    const r = requests.get(data.id);
    if (!r) {
      if (!data?.cancelled) {
        log.warn("Received response for unknown RPC id", { id: data?.id });
      }
      return;
    }
    requests.delete(data.id);
    useStore.getState().setProgress(null);
    if (data.cancelled) {
      return;
    }
    const elapsedMs = Math.round(performance.now() - r.started);
    if (data.error) {
      const err = new Error(data.error);
      if (data.errorName) err.name = data.errorName;
      if (data.stack) err.stack = data.stack;
      log.error(`RPC error: ${r.method} (${elapsedMs}ms)`, {
        id: data.id,
        error: data.error,
        stack: data.stack,
      });
      r.reject(err);
    } else {
      if (elapsedMs > 1000) {
        log.info(`RPC slow: ${r.method} (${elapsedMs}ms)`, { id: data.id });
      } else {
        log.debug(`RPC done: ${r.method} (${elapsedMs}ms)`, { id: data.id });
      }
      r.resolve(data.result);
    }
  };

  worker.onerror = (event) => {
    log.error("Git worker crashed", {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
    requests.forEach((r) =>
      r.reject(Error("Git worker stopped: " + event.message)),
    );
    requests.clear();
    useStore.getState().setProgress(null);
  };

  worker.onmessageerror = (event) => {
    log.error("Git worker message deserialization error", { event });
  };
}

export function updateLogLevel(level: LogLevel) {
  setLogLevel(level);
  worker?.postMessage({ type: "setLogLevel", level });
  log.info("Log level updated", { level });
}

function serverRpcCancelable<T = any>(
  method: string,
  args: any[],
): { promise: Promise<T>; cancel: () => void } {
  const id = ++seq;
  const started = performance.now();
  const controller = new AbortController();
  let aborted = false;

  log.debug(`HTTP RPC call: ${method}`, { id, args: summarizeValue(args) });

  const promise = new Promise<T>((resolve, reject) => {
    fetch("/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method, args }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const text = await res.text();
        let payload: any = null;
        try {
          payload = text ? JSON.parse(text) : null;
        } catch {
          if (!res.ok) {
            throw new Error(text || `HTTP ${res.status} ${res.statusText}`);
          }
          throw new Error("Invalid JSON response from git-scope server");
        }
        if (aborted) return;
        const elapsedMs = Math.round(performance.now() - started);
        if (!res.ok || payload?.error) {
          const err = new Error(
            payload?.error || `HTTP ${res.status} ${res.statusText}`,
          );
          if (payload?.errorName) err.name = payload.errorName;
          log.error(`HTTP RPC error: ${method} (${elapsedMs}ms)`, {
            id,
            status: res.status,
            error: err.message,
          });
          reject(err);
          return;
        }
        if (elapsedMs > 1000) {
          log.info(`HTTP RPC slow: ${method} (${elapsedMs}ms)`, { id });
        } else {
          log.debug(`HTTP RPC done: ${method} (${elapsedMs}ms)`, { id });
        }
        resolve(payload.result as T);
      })
      .catch((err) => {
        if (aborted || err?.name === "AbortError") return;
        const elapsedMs = Math.round(performance.now() - started);
        log.error(`HTTP RPC failed: ${method} (${elapsedMs}ms)`, {
          id,
          error: err?.message || String(err),
        });
        reject(err instanceof Error ? err : new Error(String(err)));
      });
  });

  const cancel = () => {
    if (aborted) return;
    aborted = true;
    log.debug(`HTTP RPC cancel: ${method}`, {
      id,
      elapsedMs: Math.round(performance.now() - started),
    });
    controller.abort();
  };

  return { promise, cancel };
}

export function rpcCancelable<T = any>(
  method: string,
  ...args: any[]
): { promise: Promise<T>; cancel: () => void } {
  if (isServerMode) {
    return serverRpcCancelable<T>(method, args);
  }
  const id = ++seq;
  const started = performance.now();
  const promise = new Promise<T>((resolve, reject) => {
    log.debug(`RPC call: ${method}`, { id, args: summarizeValue(args) });
    requests.set(id, { method, started, resolve, reject });
    worker!.postMessage({ id, method, args });
  });
  const cancel = () => {
    if (!requests.has(id)) return;
    requests.delete(id);
    log.debug(`RPC cancel: ${method}`, {
      id,
      elapsedMs: Math.round(performance.now() - started),
    });
    worker!.postMessage({ type: "cancel", id });
  };
  return { promise, cancel };
}

export function rpc<T = any>(method: string, ...args: any[]): Promise<T> {
  return rpcCancelable<T>(method, ...args).promise;
}

export const useStore = create<{
  snapshot: Snapshot | null;
  selected: string;
  view: string;
  progress: CloneProgress | null;
  reviewSessions: ReviewSessionSummary[];
  reviewComments: ReviewComment[];
  activeReviewSession: string | null;
  setSnapshot: (s: Snapshot) => void;
  select: (s: string) => void;
  setView: (s: string) => void;
  setProgress: (p: CloneProgress | null) => void;
  setReviewData: (d: ReviewData) => void;
  setActiveReviewSession: (name: string | null) => void;
}>((set) => ({
  snapshot: null,
  selected: "",
  view: "History",
  progress: null,
  reviewSessions: [],
  reviewComments: [],
  activeReviewSession: null,
  setSnapshot: (s) => set({ snapshot: s }),
  select: (selected) => set({ selected }),
  setView: (view) => set({ view }),
  setProgress: (progress) => set({ progress }),
  setReviewData: (d) =>
    set({ reviewSessions: d.sessions, reviewComments: d.comments }),
  setActiveReviewSession: (activeReviewSession) => set({ activeReviewSession }),
}));
