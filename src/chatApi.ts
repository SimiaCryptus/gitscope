export type ChatMode =
  | "general"
  | "log"
  | "diff"
  | "mergetool"
  | "commit"
  | "review"
  | "command";

export interface ProviderStatus {
  id: string;
  label: string;
  envVar: string;
  configured: boolean;
  exampleModels: string[];
}

export interface ChatConfig {
  defaultModel: string | null;
  defaultMaxBytes: number;
  minMaxBytes: number;
  maxMaxBytes: number;
  providers: ProviderStatus[];
  unmergedFiles: string[];
}

export interface CreateChatSessionParams {
  mode: ChatMode;
  title?: string;
  model?: string;
  maxBytes?: number;
  temperature?: number;
  initialPrompt?: string;
  replayLlm?: string;
  recordLlm?: string;

  // Log mode
  revRange?: string;
  limit?: number;
  path?: string;
  author?: string;

  // Diff mode
  diffTarget?: "working" | "staged" | "range";
  baseRef?: string;
  compareRef?: string;
  cached?: boolean;
  mergeBase?: boolean;
  ignoreWhitespace?: boolean;

  // Commit mode
  all?: boolean;
  amend?: boolean;
  allowEmpty?: boolean;

  // Review mode
  reviewSession?: string;
  reviewRev?: string;

  // Shared / Command / Mergetool
  pathspecs?: string[];
  extraArgs?: string;
  gitCommand?: string;
}

export interface ChatToolInfo {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface UiToolCall {
  id: string;
  name: string;
  arguments: Record<string, any> | any;
  result?: string;
  isError: boolean;
  status: "running" | "done" | "error";
  durationMs?: number;
}

export interface CommitDraft {
  subject: string;
  body?: string;
  formatted: string;
  all: boolean;
  amend: boolean;
  allowEmpty: boolean;
  pathspecs: string[];
}

export interface UiChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  toolCalls?: UiToolCall[];
  commitDraft?: CommitDraft;
  error?: string;
  hint?: string;
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  mode: ChatMode;
  modeLabel: string;
  model: string;
  commandDisplay: string;
  status: "idle" | "running" | "error";
  messageCount: number;
  toolCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChatSessionDetail {
  id: string;
  title: string;
  mode: ChatMode;
  modeLabel: string;
  model: string;
  maxBytes: number;
  temperature: number;
  commandDisplay: string;
  contextSummary: string;
  initialContext: string;
  truncated: boolean;
  totalContextBytes: number;
  mcpServerName?: string;
  tools: ChatToolInfo[];
  status: "idle" | "running" | "error";
  createdAt: number;
  updatedAt: number;
  messages: UiChatMessage[];
}

export interface ExecuteCommitParams {
  message: string;
  all?: boolean;
  amend?: boolean;
  allowEmpty?: boolean;
  pathspecs?: string[];
}

export interface ExecuteCommitResult {
  ok: boolean;
  oid?: string;
  output: string;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) {
      throw new Error(text || `HTTP ${res.status} ${res.statusText}`);
    }
    throw new Error("Invalid JSON response from server");
  }
  if (!res.ok || data?.error) {
    throw new Error(data?.error || `HTTP ${res.status} ${res.statusText}`);
  }
  return data as T;
}

export function fetchChatConfig(): Promise<ChatConfig> {
  return apiJson<ChatConfig>("/api/chat/config");
}

export async function listChatSessions(): Promise<ChatSessionSummary[]> {
  const res = await apiJson<{ sessions: ChatSessionSummary[] }>(
    "/api/chat/sessions",
  );
  return res.sessions || [];
}

export function createChatSession(
  params: CreateChatSessionParams,
): Promise<ChatSessionDetail> {
  return apiJson<ChatSessionDetail>("/api/chat/sessions", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export function getChatSession(id: string): Promise<ChatSessionDetail> {
  return apiJson<ChatSessionDetail>(
    `/api/chat/sessions/${encodeURIComponent(id)}`,
  );
}

export function deleteChatSession(id: string): Promise<{ ok: boolean }> {
  return apiJson<{ ok: boolean }>(
    `/api/chat/sessions/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function sendChatMessage(
  sessionId: string,
  content: string,
): Promise<{ ok: boolean; messageId: string }> {
  return apiJson<{ ok: boolean; messageId: string }>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
    },
  );
}

export function cancelChatTurn(
  sessionId: string,
): Promise<{ ok: boolean; cancelled: boolean }> {
  return apiJson<{ ok: boolean; cancelled: boolean }>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}/cancel`,
    { method: "POST", body: "{}" },
  );
}

export function executeChatCommit(
  sessionId: string,
  params: ExecuteCommitParams,
): Promise<ExecuteCommitResult> {
  return apiJson<ExecuteCommitResult>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}/commit`,
    {
      method: "POST",
      body: JSON.stringify(params),
    },
  );
}

export interface ChatStreamHandlers {
  onOpen?: () => void;
  onError?: () => void;
  onSnapshot?: (detail: ChatSessionDetail) => void;
  onTurnStart?: (payload: {
    sessionId: string;
    userMessage: UiChatMessage;
    assistantMessage: UiChatMessage;
  }) => void;
  onToolCallStart?: (payload: {
    sessionId: string;
    messageId: string;
    toolCall: UiToolCall;
  }) => void;
  onToolCallEnd?: (payload: {
    sessionId: string;
    messageId: string;
    toolCall: UiToolCall;
  }) => void;
  onAssistantMessage?: (payload: {
    sessionId: string;
    message: UiChatMessage;
  }) => void;
  onTurnError?: (payload: {
    sessionId: string;
    messageId: string;
    error: string;
    hint?: string;
  }) => void;
  onTurnEnd?: (payload: {
    sessionId: string;
    status: "idle" | "running" | "error";
    repoMayHaveChanged: boolean;
  }) => void;
}

export function subscribeChatSession(
  sessionId: string,
  handlers: ChatStreamHandlers,
): () => void {
  const es = new EventSource(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}/events`,
  );

  const parse = (ev: MessageEvent) => {
    try {
      const parsed = JSON.parse(ev.data);
      return parsed?.data ?? parsed;
    } catch {
      return null;
    }
  };

  es.onopen = () => handlers.onOpen?.();
  es.onerror = () => handlers.onError?.();

  es.addEventListener("snapshot", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onSnapshot?.(data as ChatSessionDetail);
  });
  es.addEventListener("turn_start", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onTurnStart?.(data);
  });
  es.addEventListener("tool_call_start", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onToolCallStart?.(data);
  });
  es.addEventListener("tool_call_end", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onToolCallEnd?.(data);
  });
  es.addEventListener("assistant_message", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onAssistantMessage?.(data);
  });
  es.addEventListener("turn_error", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onTurnError?.(data);
  });
  es.addEventListener("turn_end", (ev) => {
    const data = parse(ev as MessageEvent);
    if (data) handlers.onTurnEnd?.(data);
  });

  return () => {
    es.close();
  };
}

/** Builds a human-readable equivalent `git chat ...` CLI command preview from form parameters. */
export function buildCliPreview(params: CreateChatSessionParams): string {
  const parts: string[] = ["git", "chat"];
  if (params.model?.trim()) {
    parts.push("--model", params.model.trim());
  }
  if (params.maxBytes && params.maxBytes !== 20480) {
    parts.push("--max-bytes", String(params.maxBytes));
  }
  const paths = (params.pathspecs || [])
    .map((p) => p.trim())
    .filter(Boolean);

  switch (params.mode) {
    case "general":
      break;
    case "log": {
      parts.push("log");
      if (params.limit && params.limit !== 20) {
        parts.push("-n", String(params.limit));
      }
      if (params.author?.trim()) {
        parts.push(`--author=${params.author.trim()}`);
      }
      if (params.extraArgs?.trim()) {
        parts.push(params.extraArgs.trim());
      }
      if (params.revRange?.trim()) {
        parts.push(params.revRange.trim());
      }
      const logPaths = [...paths];
      if (params.path?.trim()) logPaths.push(params.path.trim());
      if (logPaths.length > 0) {
        parts.push("--", ...logPaths);
      }
      break;
    }
    case "diff": {
      parts.push("diff");
      if (params.diffTarget === "staged" || params.cached) {
        parts.push("--cached");
      }
      if (params.mergeBase) parts.push("--merge-base");
      if (params.ignoreWhitespace) parts.push("-w");
      if (params.extraArgs?.trim()) parts.push(params.extraArgs.trim());
      if (params.diffTarget === "range") {
        if (params.revRange?.trim()) {
          parts.push(params.revRange.trim());
        } else if (params.baseRef?.trim() && params.compareRef?.trim()) {
          const sep = params.mergeBase ? "..." : "..";
          parts.push(`${params.baseRef.trim()}${sep}${params.compareRef.trim()}`);
        } else if (params.baseRef?.trim()) {
          parts.push(params.baseRef.trim());
        }
      } else if (params.revRange?.trim()) {
        parts.push(params.revRange.trim());
      }
      if (paths.length > 0) {
        parts.push("--", ...paths);
      }
      break;
    }
    case "mergetool": {
      parts.push("mergetool");
      if (paths.length > 0) {
        parts.push("--", ...paths);
      }
      break;
    }
    case "commit": {
      parts.push("commit");
      if (params.all) parts.push("-a");
      if (params.amend) parts.push("--amend");
      if (params.allowEmpty) parts.push("--allow-empty");
      if (paths.length > 0) {
        parts.push("--", ...paths);
      }
      break;
    }
    case "review": {
      parts.push("review");
      if (params.reviewSession?.trim()) {
        parts.push(params.reviewSession.trim());
      }
      if (params.reviewRev?.trim()) {
        parts.push("--rev", params.reviewRev.trim());
      }
      break;
    }
    case "command": {
      const cmd = (params.gitCommand || "status --short --branch")
        .trim()
        .replace(/^git\s+/, "");
      if (cmd) parts.push(cmd);
      break;
    }
  }
  return parts.join(" ");
}
