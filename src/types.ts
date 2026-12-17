export type WorkspaceBackendKind = "idb" | "local-fs" | "http-fs" | "server";
export type HttpRepoLayout = "git-only" | "full";
export type HttpMountInfo = {
  url: string;
  layout: HttpRepoLayout;
  revision?: string;
};
export type HttpDirEntry = {
  name: string;
  type: "file" | "dir";
  size?: number;
  mtimeMs?: number;
};
export type HttpDirIndex = {
  version: 1;
  dir: string;
  entries: HttpDirEntry[];
};
export type HttpRepoManifest = {
  version: 1;
  name?: string;
  description?: string;
  generatedAt?: string;
  revision?: string;
  layout: HttpRepoLayout;
  indexFile?: string;
  defaultBranch?: string;
  head?: string;
  stats?: {
    fileCount: number;
    totalBytes: number;
    packCount?: number;
    looseObjectCount?: number;
  };
  inlineDirs?: Record<string, HttpDirEntry[]>;
};
export type HttpCatalogRepo = {
  name: string;
  path: string;
  description?: string;
  defaultBranch?: string;
  updatedAt?: string;
};
export type HttpCatalog = {
  version: 1;
  title?: string;
  repos: HttpCatalogRepo[];
};
export type RemoteInfo = {
  name: string;
  url: string;
  viaProxy: boolean;
};
export type CatalogRepo = {
  name: string;
  full_name: string;
  owner: string;
  description: string;
  clone_url: string;
  html_url: string;
  default_branch: string;
  pushed_at: string;
  stargazers_count: number;
  language: string;
};
export type CloneProgress = {
  phase: string;
  loaded: number;
  total?: number;
};
export type WorkspaceSummary = {
  id: string;
  name: string;
  backend: WorkspaceBackendKind;
  lab: boolean;
  permissionMode?: "read" | "readwrite";
  remote?: RemoteInfo;
  httpMount?: HttpMountInfo;
  repoPath?: string;
};
export type McsMetadata = {
  ratio: number;
  compressionPct: number;
  baselineCost?: number;
  bodyCost?: number;
  residualCost?: number;
  totalCost?: number;
  metric?: string;
  tools?: string;
  model?: string;
};
export type Commit = {
  oid: string;
  message: string;
  parents: string[];
  author: string;
  time: number;
  mcs?: McsMetadata;
};
export type Entry = { path: string; head: number; work: number; stage: number };
export type Snapshot = {
  id: string;
  name: string;
  backend: WorkspaceBackendKind;
  permissionMode?: "read" | "readwrite";
  remote?: RemoteInfo;
  httpMount?: HttpMountInfo;
  repoPath?: string;
  lab: boolean;
  head: string;
  branch: string;
  branches: { name: string; oid: string }[];
  tags: { name: string; oid: string }[];
  commits: Commit[];
  hasMoreCommits?: boolean;
  status: Entry[];
  files: string[];
};
export type CommitNote = {
  ref: string;
  text: string;
};
export type Detail = {
  files: string[];
  changed: { path: string; before: string; after: string }[];
  refs: string[];
  notes: CommitNote[];
};
export type BranchComparison = {
  base: string;
  compare: string;
  baseOid: string;
  compareOid: string;
  mergeBase: string | null;
  aheadOids: string[];
  behindOids: string[];
  commits: Commit[];
};
export type ReviewCommentSide = "original" | "modified";
export type ReviewComment = {
  id: string;
  session: string;
  commitOid: string;
  path: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  side: ReviewCommentSide;
  selectedText?: string;
  body: string;
  author: string;
  createdAt: number;
  updatedAt?: number;
};
export type ReviewSessionNotePayload = {
  version: 1;
  session: string;
  commitOid: string;
  comments: ReviewComment[];
};
export type ReviewSessionSummary = {
  name: string;
  ref: string;
  commentCount: number;
};
export type ReviewData = {
  sessions: ReviewSessionSummary[];
  comments: ReviewComment[];
};
export type RecollectCommentStatus = "unchanged" | "relocated" | "dropped";
export type RecollectCommentOutcome = {
  commentId: string;
  path: string;
  oldCommitOid: string;
  oldSpan: string;
  newSpan?: string;
  status: RecollectCommentStatus;
  reason?: string;
  bodyPreview: string;
};
export type RecollectReviewReport = {
  sourceSession: string;
  targetSession: string;
  targetCommitOid: string;
  forked: boolean;
  dryRun: boolean;
  totalComments: number;
  keptCount: number;
  unchangedCount: number;
  relocatedCount: number;
  droppedCount: number;
  removedNoteCommits: string[];
  outcomes: RecollectCommentOutcome[];
};
export type RecollectReviewResponse = {
  report: RecollectReviewReport;
  reviewData: ReviewData;
};
export type BlameLine = {
  line: number;
  oid: string;
  author: string;
  time: number;
  message: string;
  uncommitted?: boolean;
};
export type GitHookInfo = {
  name: string;
  exists: boolean;
  enabled: boolean;
  hasSample: boolean;
  content: string;
  sampleContent?: string;
  path: string;
  size: number;
  isCustom?: boolean;
};
export type GitHooksSnapshot = {
  hooksPath: string;
  configuredHooksPath?: string;
  isCustomPath: boolean;
  hooks: GitHookInfo[];
};
export type GitRemoteBranchInfo = {
  name: string;
  fullName: string;
  oid: string;
};
export type GitRemoteDetail = {
  name: string;
  fetchUrl: string;
  pushUrl?: string;
  fetchRefspecs: string[];
  headBranch?: string;
  branches: GitRemoteBranchInfo[];
};
export type GitRemotesSnapshot = {
  remotes: GitRemoteDetail[];
};
export type SubmoduleStatusKind =
  | "clean"
  | "uninitialized"
  | "modified"
  | "dirty"
  | "missing-gitlink"
  | "untracked-gitlink";
export type SubmoduleAncestorInfo = {
  name: string;
  repoPath: string;
  relativePath: string;
  branch?: string;
  head?: string;
  recordedOid?: string;
  remoteUrl?: string;
  depth: number;
};
export type GitSubmoduleInfo = {
  name: string;
  path: string;
  fullPath: string;
  parentPath?: string;
  depth: number;
  repoPath?: string;
  url: string;
  resolvedUrl?: string;
  branch?: string;
  update?: string;
  shallow?: boolean;
  ignore?: string;
  recordedOid?: string;
  checkedOutOid?: string;
  checkedOutBranch?: string;
  checkedOutMessage?: string;
  configured: boolean;
  initialized: boolean;
  dirty: boolean;
  gitdir?: string;
  nestedCount?: number;
  status: SubmoduleStatusKind;
};
export type GitSubmodulesSnapshot = {
  hasGitmodules: boolean;
  parentRemoteUrl?: string;
  ancestors: SubmoduleAncestorInfo[];
  submodules: GitSubmoduleInfo[];
};
export type SubmoduleLogSnapshot = {
  name: string;
  path: string;
  head?: string;
  branch?: string;
  commits: Commit[];
};
export type CommandActionResult = {
  snapshot: Snapshot;
  output: string;
};
