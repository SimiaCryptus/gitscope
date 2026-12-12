export interface WatcherMirrorStatus {
  exists: boolean;
  headOid?: string;
  headShortOid?: string;
  headTimestamp?: number;
  headMessage?: string;
  commitCount: number;
  gitDirBytes: number;
}

export interface WatcherEntry {
  id: string;
  running: boolean;
  pid?: number;
  isCurrentRepo: boolean;
  repoRoot: string;
  repoName: string;
  sourceBranch: string;
  watchBranch: string;
  isRemote: boolean;
  remoteName?: string;
  pushTarget: string;
  mirrorDir: string;
  logFile: string;
  pidFile: string;
  startedAt: number;
  logBytes: number;
  mirror: WatcherMirrorStatus;
}

export interface WatchersSnapshot {
  supported: boolean;
  watchersDir: string;
  watcherBin?: string;
  gitWatchBin?: string;
  repoPath: string;
  repoName: string;
  currentBranch: string;
  remotes: string[];
  watchers: WatcherEntry[];
}

export interface StartWatcherRequest {
  watchBranch: string;
  remoteName?: string;
  debounce?: string;
  maxWait?: string;
  minInterval?: string;
  maxFileSize?: string;
  excludes?: string[];
  force?: boolean;
}

export interface RestartWatcherRequest {
  debounce?: string;
  maxWait?: string;
  minInterval?: string;
  maxFileSize?: string;
  excludes?: string[];
  force?: boolean;
}

export interface WatcherActionResponse {
  ok: boolean;
  message: string;
  output?: string;
  snapshot: WatchersSnapshot;
}

export interface WatcherLogsResponse {
  id: string;
  logFile: string;
  exists: boolean;
  lines: string[];
  totalLines: number;
  sizeBytes: number;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) {
      throw new Error(text || `HTTP ${res.status} ${res.statusText}`);
    }
    throw new Error("Invalid JSON response from git-scope server");
  }
  if (!res.ok || data?.error) {
    throw new Error(data?.error || `HTTP ${res.status} ${res.statusText}`);
  }
  return data as T;
}

export function fetchWatchersSnapshot(): Promise<WatchersSnapshot> {
  return requestJson<WatchersSnapshot>("/api/watchers");
}

export function startWatcher(
  req: StartWatcherRequest,
): Promise<WatcherActionResponse> {
  return requestJson<WatcherActionResponse>("/api/watchers/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
}

export function stopWatcher(id: string): Promise<WatcherActionResponse> {
  return requestJson<WatcherActionResponse>(
    `/api/watchers/${encodeURIComponent(id)}/stop`,
    { method: "POST" },
  );
}

export function flushWatcher(id: string): Promise<WatcherActionResponse> {
  return requestJson<WatcherActionResponse>(
    `/api/watchers/${encodeURIComponent(id)}/flush`,
    { method: "POST" },
  );
}

export function syncWatcher(id: string): Promise<WatcherActionResponse> {
  return requestJson<WatcherActionResponse>(
    `/api/watchers/${encodeURIComponent(id)}/sync`,
    { method: "POST" },
  );
}

export function restartWatcher(
  id: string,
  req: RestartWatcherRequest = {},
): Promise<WatcherActionResponse> {
  return requestJson<WatcherActionResponse>(
    `/api/watchers/${encodeURIComponent(id)}/restart`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    },
  );
}

export function deleteWatcher(id: string): Promise<WatcherActionResponse> {
  return requestJson<WatcherActionResponse>(
    `/api/watchers/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function fetchWatcherLogs(
  id: string,
  lines = 200,
): Promise<WatcherLogsResponse> {
  return requestJson<WatcherLogsResponse>(
    `/api/watchers/${encodeURIComponent(id)}/logs?lines=${encodeURIComponent(String(lines))}`,
  );
}
