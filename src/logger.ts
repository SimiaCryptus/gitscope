export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface LogEntry {
  ts: string;
  level: Exclude<LogLevel, 'silent'>;
  scope: string;
  message: string;
  data?: unknown;
}

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const MAX_HISTORY = 300;
const STORAGE_KEY = 'gitscope-log-level';

const history: LogEntry[] = [];
const listeners = new Set<(entry: LogEntry) => void>();

function detectInitialLevel(): LogLevel {
  try {
    if (typeof globalThis.location !== 'undefined') {
      const params = new URLSearchParams(globalThis.location.search);
      const qLevel = params.get('log') || (params.has('debug') ? 'debug' : null);
      if (qLevel && qLevel in LEVEL_RANK) return qLevel as LogLevel;
    }
  } catch {
    // Ignore URL parsing errors in non-standard environments
  }
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const saved = globalThis.localStorage.getItem(STORAGE_KEY);
      if (saved && saved in LEVEL_RANK) return saved as LogLevel;
    }
  } catch {
    // Ignore storage access errors (e.g. worker or restricted contexts)
  }
  try {
    if ((import.meta as any)?.env?.DEV) return 'debug';
  } catch {
    // Ignore
  }
  return 'info';
}

let currentLevel: LogLevel = detectInitialLevel();

export function getLogLevel(): LogLevel {
  return currentLevel;
}

export function setLogLevel(level: LogLevel): void {
  if (!(level in LEVEL_RANK)) return;
  currentLevel = level;
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(STORAGE_KEY, level);
    }
  } catch {
    // Ignore
  }
}

export function onLogEntry(listener: (entry: LogEntry) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getLogHistory(): readonly LogEntry[] {
  return history;
}

export function clearLogHistory(): void {
  history.length = 0;
}

export function recordExternalLog(entry: LogEntry): void {
  history.push(entry);
  if (history.length > MAX_HISTORY) {
    history.splice(0, history.length - MAX_HISTORY);
  }
}

export function summarizeValue(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'boolean' || typeof val === 'number') return val;
  if (typeof val === 'string') {
    return val.length > 160 ? `${val.slice(0, 120)}… (${val.length} chars)` : val;
  }
  if (val instanceof Uint8Array) {
    return `Uint8Array(${val.byteLength} bytes)`;
  }
  if (val instanceof ArrayBuffer) {
    return `ArrayBuffer(${val.byteLength} bytes)`;
  }
  if (val instanceof Error) {
    return {
      name: val.name,
      message: val.message,
      stack: val.stack,
    };
  }
  if (typeof val === 'object') {
    if (
      'kind' in (val as any) &&
      'name' in (val as any) &&
      typeof (val as any).getDirectoryHandle === 'function'
    ) {
      return `FileSystemDirectoryHandle(${(val as any).name})`;
    }
    if (depth >= 2) {
      return Array.isArray(val) ? `Array(${val.length})` : '[Object]';
    }
    if (Array.isArray(val)) {
      if (val.length > 8) {
        return [
          ...val.slice(0, 6).map((v) => summarizeValue(v, depth + 1)),
          `…+${val.length - 6} more`,
        ];
      }
      return val.map((v) => summarizeValue(v, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = summarizeValue(v, depth + 1);
    }
    return out;
  }
  return String(val);
}

export function formatError(err: unknown): {
  name: string;
  message: string;
  stack?: string;
} {
  if (err instanceof Error) {
    return {
      name: err.name || 'Error',
      message: err.message || String(err),
      stack: err.stack,
    };
  }
  return {
    name: 'Error',
    message: typeof err === 'string' ? err : String(err),
  };
}

function emit(
  level: Exclude<LogLevel, 'silent'>,
  scope: string,
  message: string,
  data?: unknown
): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(data !== undefined ? { data: summarizeValue(data) } : {}),
  };

  history.push(entry);
  if (history.length > MAX_HISTORY) {
    history.splice(0, history.length - MAX_HISTORY);
  }

  for (const listener of listeners) {
    try {
      listener(entry);
    } catch {
      // Never let a log listener break execution
    }
  }

  if (LEVEL_RANK[level] < LEVEL_RANK[currentLevel]) return;

  const prefix = `[GitScope:${scope}]`;
  const fn =
    level === 'error'
      ? console.error
      : level === 'warn'
        ? console.warn
        : level === 'info'
          ? console.info
          : console.debug;

  if (entry.data !== undefined) {
    fn(prefix, message, entry.data);
  } else {
    fn(prefix, message);
  }
}

export interface Logger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export function createLogger(scope: string): Logger {
  return {
    debug: (message, data) => emit('debug', scope, message, data),
    info: (message, data) => emit('info', scope, message, data),
    warn: (message, data) => emit('warn', scope, message, data),
    error: (message, data) => emit('error', scope, message, data),
  };
}

export function buildDiagnosticsReport(context: Record<string, unknown> = {}): string {
  const report = {
    generatedAt: new Date().toISOString(),
    url: typeof window !== 'undefined' ? window.location.href : undefined,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    online: typeof navigator !== 'undefined' ? navigator.onLine : undefined,
    logLevel: currentLevel,
    supportsFileSystemAccess: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
    context,
    recentLogs: history.slice(-100),
  };
  return JSON.stringify(report, null, 2);
}

export function installGlobalErrorHandlers(scope = 'global'): () => void {
  const log = createLogger(scope);
  const onError = (event: ErrorEvent) => {
    log.error('Uncaught error', {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      error: event.error ? formatError(event.error) : undefined,
    });
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    log.error('Unhandled promise rejection', formatError(event.reason));
  };
  globalThis.addEventListener('error', onError);
  globalThis.addEventListener('unhandledrejection', onRejection);
  return () => {
    globalThis.removeEventListener('error', onError);
    globalThis.removeEventListener('unhandledrejection', onRejection);
  };
}
