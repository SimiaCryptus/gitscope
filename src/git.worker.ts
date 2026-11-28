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

let chain = Promise.resolve();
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
  chain = chain.then(async () => {
    const started = performance.now();
    lastProgressPhase = "";
    log.debug(`RPC start: ${data.method}`, {
      id: data.id,
      args: summarizeValue(data.args),
    });
    try {
      const result = await navigator.locks.request(
        "gitscope-repository-write",
        async () => {
          try {
            return await engine.run(data.method, data.args);
          } finally {
            await engine.flush();
          }
        },
      );
      const elapsedMs = Math.round(performance.now() - started);
      log.debug(`RPC ok: ${data.method}`, { id: data.id, elapsedMs });
      self.postMessage({ id: data.id, result });
    } catch (e: any) {
      const elapsedMs = Math.round(performance.now() - started);
      const errInfo = formatError(e);
      log.error(`RPC failed: ${data.method} (${elapsedMs}ms)`, {
        id: data.id,
        args: summarizeValue(data.args),
        ...errInfo,
      });
      self.postMessage({
        id: data.id,
        error: errInfo.message,
        errorName: errInfo.name,
        stack: errInfo.stack,
      });
    }
  });
};
