import "./polyfills";
import FS from "@isomorphic-git/lightning-fs";
import { Engine } from "./engine";
import { createDefaultRegistry } from "./fs/registry";
import {
  createLogger,
  formatError,
  installGlobalErrorHandlers,
  onLogEntry,
  setLogLevel,
  summarizeValue,
  type LogLevel,
} from "./logger";

const log = createLogger("worker");

installGlobalErrorHandlers("worker");

onLogEntry((entry) => {
  try {
    self.postMessage({ type: "log", entry });
  } catch {
    // Ignore serialization failures for log forwarding
  }
});

log.info("Git worker initialized");

let lastProgressPhase = "";
const engine = new Engine(new FS("gitscope-v1"), createDefaultRegistry(), {
  onProgress(progress) {
    if (progress.phase !== lastProgressPhase) {
      lastProgressPhase = progress.phase;
      log.debug("Progress phase", progress);
    }
    self.postMessage({ type: "progress", progress });
  },
});

const READ_ONLY_METHODS = new Set([
  "list",
  "catalog",
  "fetchHttpCatalog",
  "detail",
  "file",
  "fileAtCommit",
  "snapshot",
  "filterCommitsByPath",
  "compareBranches",
  "listReviews",
  "blame",
  "listHooks",
  "listRemotes",
  "listSubmodules",
  "submoduleLog",
]);

interface QueuedTask {
  id: number;
  method: string;
  args: any[];
  enqueuedAt: number;
}

const pending: QueuedTask[] = [];
const cancelled = new Set<number>();
let processing = false;

async function withRepoLock<T>(
  readOnly: boolean,
  fn: () => Promise<T>,
): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(
      "gitscope-repository-write",
      { mode: readOnly ? "shared" : "exclusive" },
      fn,
    );
  }
  return fn();
}

async function drainQueue() {
  if (processing) return;
  processing = true;
  try {
    while (pending.length > 0) {
      const task = pending.shift()!;
      if (cancelled.has(task.id)) {
        cancelled.delete(task.id);
        log.debug(`RPC skipped (cancelled in queue): ${task.method}`, {
          id: task.id,
          queueMs: Math.round(performance.now() - task.enqueuedAt),
        });
        self.postMessage({ id: task.id, cancelled: true });
        continue;
      }

      const started = performance.now();
      const queueMs = Math.round(started - task.enqueuedAt);
      const readOnly = READ_ONLY_METHODS.has(task.method);
      lastProgressPhase = "";
      log.debug(`RPC start: ${task.method}`, {
        id: task.id,
        queueMs,
        args: summarizeValue(task.args),
      });

      try {
        const result = await withRepoLock(readOnly, async () => {
          try {
            return await engine.run(task.method, task.args);
          } finally {
            if (!readOnly) {
              await engine.flush();
            }
          }
        });
        const execMs = Math.round(performance.now() - started);
        const totalMs = Math.round(performance.now() - task.enqueuedAt);
        if (cancelled.has(task.id)) {
          cancelled.delete(task.id);
          log.debug(`RPC discarded (cancelled during execution): ${task.method}`, {
            id: task.id,
            execMs,
            queueMs,
            totalMs,
          });
          self.postMessage({ id: task.id, cancelled: true });
          continue;
        }
        const perf = { id: task.id, execMs, queueMs, totalMs };
        if (execMs > 1000 || queueMs > 500) {
          log.warn(`Slow RPC: ${task.method}`, perf);
        } else {
          log.debug(`RPC ok: ${task.method}`, perf);
        }
        self.postMessage({ id: task.id, result });
      } catch (e: any) {
        const execMs = Math.round(performance.now() - started);
        const errInfo = formatError(e);
        if (cancelled.has(task.id)) {
          cancelled.delete(task.id);
          self.postMessage({ id: task.id, cancelled: true });
          continue;
        }
        log.error(`RPC failed: ${task.method} (${execMs}ms)`, {
          id: task.id,
          queueMs,
          args: summarizeValue(task.args),
          ...errInfo,
        });
        self.postMessage({
          id: task.id,
          error: errInfo.message,
          errorName: errInfo.name,
          stack: errInfo.stack,
        });
      }
    }
  } finally {
    processing = false;
  }
}

self.onmessage = ({
  data,
}: {
  data: {
    type?: string;
    level?: LogLevel;
    id: number;
    method: string;
    args: any[];
  };
}) => {
  if (data?.type === "setLogLevel" && data.level) {
    setLogLevel(data.level);
    log.debug("Worker log level updated", { level: data.level });
    return;
  }
  if (data?.type === "cancel" && typeof data.id === "number") {
    cancelled.add(data.id);
    const idx = pending.findIndex((t) => t.id === data.id);
    if (idx !== -1) {
      const [removed] = pending.splice(idx, 1);
      cancelled.delete(data.id);
      log.debug(`RPC cancelled before start: ${removed.method}`, {
        id: data.id,
        queueMs: Math.round(performance.now() - removed.enqueuedAt),
      });
      self.postMessage({ id: data.id, cancelled: true });
    }
    return;
  }
  pending.push({
    id: data.id,
    method: data.method,
    args: data.args,
    enqueuedAt: performance.now(),
  });
  void drainQueue();
};
