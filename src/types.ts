export type WorkspaceBackendKind = "idb" | "local-fs" | "server";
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
export type CommandActionResult = {
  snapshot: Snapshot;
  output: string;
};
