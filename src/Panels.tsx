import { useState, useEffect, useMemo, useRef } from 'react';
import {
  GitBranch,
  GitCommitHorizontal,
  LoaderCircle,
  TerminalSquare,
  FileCode2,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Plus,
  History,
  PanelLeft,
  Columns3,
  Rows3,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { rpc, rpcCancelable, useStore } from './store';
import { Code, Diff, type DiffHandle, type ReviewSelectionDraft } from './Editor';
import { filterCommentsForDiffView, filterCommentsForSourceView } from './review';
import {
  DockWorkspace,
  type DockPanelConfig,
  type DockLayoutPreset,
  type LayoutNode,
} from './DockWorkspace';
import {
  buildFileTree,
  collectAllDirPaths,
  ancestorDirs,
  ChangedFilesTree,
  type FileTreeNode,
} from './FileTree';
import { createLogger, formatError } from './logger';
import type { BlameLine, ReviewComment, ReviewData, Snapshot } from './types';

function createDefaultWorkingLayout(): LayoutNode {
  return {
    type: 'split',
    id: 'wf-root-row',
    direction: 'row',
    ratio: 0.25,
    a: { type: 'panel', id: 'files' },
    b: {
      type: 'split',
      id: 'wf-right-col',
      direction: 'column',
      ratio: 0.62,
      a: { type: 'panel', id: 'editor' },
      b: { type: 'panel', id: 'staging' },
    },
  };
}

function createColumnsWorkingLayout(): LayoutNode {
  return {
    type: 'split',
    id: 'wf-cols-outer',
    direction: 'row',
    ratio: 0.24,
    a: { type: 'panel', id: 'files' },
    b: {
      type: 'split',
      id: 'wf-cols-inner',
      direction: 'row',
      ratio: 0.62,
      a: { type: 'panel', id: 'editor' },
      b: { type: 'panel', id: 'staging' },
    },
  };
}

function createStackedWorkingLayout(): LayoutNode {
  return {
    type: 'split',
    id: 'wf-stack-outer',
    direction: 'column',
    ratio: 0.3,
    a: { type: 'panel', id: 'files' },
    b: {
      type: 'split',
      id: 'wf-stack-inner',
      direction: 'column',
      ratio: 0.58,
      a: { type: 'panel', id: 'editor' },
      b: { type: 'panel', id: 'staging' },
    },
  };
}

const workingPresets: DockLayoutPreset[] = [
  {
    label: 'Default',
    title: 'Sidebar + editor & staging',
    icon: <PanelLeft size={13} />,
    layout: createDefaultWorkingLayout,
  },
  {
    label: 'Columns',
    title: 'Three-column layout',
    icon: <Columns3 size={13} />,
    layout: createColumnsWorkingLayout,
  },
  {
    label: 'Stacked',
    title: 'Stacked layout',
    icon: <Rows3 size={13} />,
    layout: createStackedWorkingLayout,
  },
];

const log = createLogger('panels');
type Run = (method: string, ...args: any[]) => Promise<any>;

export function Changes({
  snapshot,
  run,
  busy,
  initialFile,
  onFileChange,
  onFocusHistory,
  onSelectCommit,
}: {
  snapshot: Snapshot;
  run: Run;
  busy: boolean;
  initialFile?: string;
  onFileChange?: (path: string) => void;
  onFocusHistory?: (path: string) => void;
  onSelectCommit?: (oid: string, path?: string) => void;
}) {
  const [path, setPath] = useState(
      () =>
        (initialFile && snapshot.files.includes(initialFile) ? initialFile : snapshot.files[0]) ||
        'README.md'
    ),
    [text, setText] = useState(''),
    [original, setOriginal] = useState(''),
    [headText, setHeadText] = useState(''),
    [editorMode, setEditorMode] = useState<'source' | 'diff'>('source'),
    [stagingView, setStagingView] = useState<'list' | 'tree'>('list'),
    [diffChanges, setDiffChanges] = useState<{ count: number; current: number }>({
      count: 0,
      current: 0,
    }),
    [fileLoading, setFileLoading] = useState(true),
    [message, setMessage] = useState(''),
    [newPath, setNewPath] = useState(''),
    [error, setError] = useState(''),
    [showBlame, setShowBlame] = useState(false),
    [blameLines, setBlameLines] = useState<BlameLine[]>([]),
    [blameLoading, setBlameLoading] = useState(false);
  const diffRef = useRef<DiffHandle>(null);
  const { reviewComments, activeReviewSession, setReviewData } = useStore();

  const sourceReviewComments = useMemo(
    () =>
      filterCommentsForSourceView(reviewComments, {
        commitOid: snapshot.head,
        path,
        activeSession: activeReviewSession,
      }),
    [reviewComments, snapshot.head, path, activeReviewSession]
  );

  const diffReviewComments = useMemo(
    () =>
      filterCommentsForDiffView(reviewComments, {
        modifiedCommitOid: snapshot.head,
        path,
        activeSession: activeReviewSession,
      }),
    [reviewComments, snapshot.head, path, activeReviewSession]
  );

  const handleAddReviewComment = async (draft: ReviewSelectionDraft & { body: string }) => {
    if (!activeReviewSession || !snapshot.head || !path) return;
    const data = await rpc<ReviewData>('addReviewComment', {
      session: activeReviewSession,
      commitOid: snapshot.head,
      path,
      startLine: draft.startLine,
      startColumn: draft.startColumn,
      endLine: draft.endLine,
      endColumn: draft.endColumn,
      side: draft.side,
      selectedText: draft.selectedText,
      body: draft.body,
    });
    setReviewData(data);
  };

  const handleUpdateReviewComment = async (comment: ReviewComment, body: string) => {
    const data = await rpc<ReviewData>('updateReviewComment', {
      session: comment.session,
      commitOid: comment.commitOid,
      commentId: comment.id,
      body,
    });
    setReviewData(data);
  };

  const handleDeleteReviewComment = async (comment: ReviewComment) => {
    const data = await rpc<ReviewData>('deleteReviewComment', {
      session: comment.session,
      commitOid: comment.commitOid,
      commentId: comment.id,
    });
    setReviewData(data);
  };

  useEffect(() => {
    if (!showBlame || editorMode !== 'source' || fileLoading || error || !path) {
      setBlameLines([]);
      setBlameLoading(false);
      return;
    }
    let active = true;
    setBlameLoading(true);
    const req = rpcCancelable<BlameLine[]>('blame', path, snapshot.head || undefined, text);
    req.promise
      .then((lines) => {
        if (!active) return;
        setBlameLines(lines);
        setBlameLoading(false);
      })
      .catch((e) => {
        log.warn('Failed to load blame for working file', {
          path,
          error: formatError(e),
        });
        if (!active) return;
        setBlameLines([]);
        setBlameLoading(false);
      });
    return () => {
      active = false;
      req.cancel();
    };
  }, [showBlame, editorMode, fileLoading, error, path, snapshot.head, text]);

  const tree = useMemo(() => buildFileTree(snapshot.files), [snapshot.files]);
  const allDirPaths = useMemo(() => collectAllDirPaths(tree), [tree]);

  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => {
    if (snapshot.files.length <= 60) {
      return new Set(allDirPaths);
    }
    const initial = new Set<string>(ancestorDirs(path));
    for (const node of tree) {
      if (node.kind === 'dir') initial.add(node.path);
    }
    return initial;
  });

  useEffect(() => {
    const ancestors = ancestorDirs(path);
    if (!ancestors.length) return;
    setExpandedDirs((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const dir of ancestors) {
        if (!next.has(dir)) {
          next.add(dir);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [path]);

  const { statusByPath, dirtyDirs } = useMemo(() => {
    const map = new Map<string, string>();
    const dirs = new Set<string>();
    for (const entry of snapshot.status) {
      if (entry.head === entry.work && entry.work === entry.stage) continue;
      const badge =
        entry.head === 0 && entry.stage === 0
          ? 'U'
          : entry.head !== entry.stage && entry.work === entry.stage
            ? 'S'
            : 'M';
      map.set(entry.path, badge);
      for (const dir of ancestorDirs(entry.path)) {
        dirs.add(dir);
      }
    }
    return { statusByPath: map, dirtyDirs: dirs };
  }, [snapshot.status]);

  useEffect(() => {
    if (initialFile && snapshot.files.includes(initialFile) && initialFile !== path) {
      setPath(initialFile);
    }
  }, [initialFile]);

  useEffect(() => {
    let active = true;
    const started = performance.now();
    setFileLoading(true);
    setError('');
    const workReq = rpcCancelable<string>('file', path);
    const headReq = snapshot.head ? rpcCancelable<string>('file', path, 'HEAD') : null;
    Promise.all([workReq.promise, headReq ? headReq.promise.catch(() => '') : Promise.resolve('')])
      .then(([t, h]) => {
        if (active) {
          setText(t);
          setOriginal(t);
          setHeadText(h);
          setError('');
          setFileLoading(false);
          const elapsedMs = Math.round(performance.now() - started);
          if (elapsedMs > 250) {
            log.info('Loaded working file', { path, elapsedMs });
          }
        }
      })
      .catch((e) => {
        log.warn('Failed to read working file', {
          path,
          error: formatError(e),
        });
        if (active) {
          setError(e.message);
          setFileLoading(false);
        }
      });
    return () => {
      active = false;
      workReq.cancel();
      headReq?.cancel();
    };
  }, [path, snapshot.id, snapshot.head]);

  const dirty = text !== original;
  const choose = (p: string, mode?: 'source' | 'diff') => {
    if (p !== path && dirty && !confirm('Discard unsaved editor changes?')) return;
    setPath(p);
    if (mode) setEditorMode(mode);
    onFileChange?.(p);
  };

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const allExpanded = allDirPaths.length > 0 && allDirPaths.every((d) => expandedDirs.has(d));

  const renderNodes = (nodes: FileTreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.kind === 'dir') {
        const isOpen = expandedDirs.has(node.path);
        const hasDirty = dirtyDirs.has(node.path);
        return (
          <div className="tree-group" key={node.path}>
            <button
              type="button"
              className="tree-row tree-dir"
              style={{ paddingLeft: 8 + depth * 14 }}
              aria-expanded={isOpen}
              title={node.path}
              onClick={() => toggleDir(node.path)}
            >
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {isOpen ? (
                <FolderOpen size={14} className="tree-folder-icon" />
              ) : (
                <Folder size={14} className="tree-folder-icon" />
              )}
              <span className="tree-name">{node.name}</span>
              {!isOpen && hasDirty && <span className="dot green" />}
            </button>
            {isOpen && <div className="tree-children">{renderNodes(node.children, depth + 1)}</div>}
          </div>
        );
      }
      const badge = statusByPath.get(node.path);
      return (
        <button
          type="button"
          key={node.path}
          className={'tree-row tree-file ' + (node.path === path ? 'active' : '')}
          style={{ paddingLeft: 24 + depth * 14 }}
          title={node.path}
          onClick={() => choose(node.path, 'source')}
        >
          <FileCode2 size={14} />
          <span className="tree-name">{node.name}</span>
          {badge && <em className="tree-badge">{badge}</em>}
        </button>
      );
    });

  const changedStatusEntries = useMemo(
    () => snapshot.status.filter((s) => s.head !== s.work || s.work !== s.stage),
    [snapshot.status]
  );

  const workingPanels: DockPanelConfig[] = [
    {
      id: 'files',
      title: `Working files (${snapshot.files.length})`,
      icon: <FolderOpen size={15} />,
      headerExtra:
        allDirPaths.length > 0 ? (
          <button
            type="button"
            className="tree-toggle-all"
            title={allExpanded ? 'Collapse all folders' : 'Expand all folders'}
            onClick={() => setExpandedDirs(allExpanded ? new Set() : new Set(allDirPaths))}
          >
            {allExpanded ? 'Collapse' : 'Expand'}
          </button>
        ) : undefined,
      content: (
        <aside className="file-sidebar dock-file-sidebar">
          <label className="working-branch-bar">
            <GitBranch size={13} />
            <select
              aria-label="Check out branch"
              value={snapshot.branch}
              disabled={busy}
              onChange={(e) => run('checkout', e.target.value)}
            >
              {snapshot.branch === 'detached' && <option>detached</option>}
              {snapshot.branches.map((b) => (
                <option key={b.name}>{b.name}</option>
              ))}
            </select>
          </label>
          <div className="file-tree" role="tree" aria-label="Working directory">
            {renderNodes(tree)}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newPath) return;
              if (snapshot.files.includes(newPath)) {
                choose(newPath);
                return;
              }
              run('save', newPath, '').then((s) => {
                if (s) {
                  setPath(newPath);
                  onFileChange?.(newPath);
                  setNewPath('');
                }
              });
            }}
          >
            <input
              aria-label="New file path"
              placeholder="src/new-file.ts"
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
            />
            <button disabled={busy} className="secondary">
              <Plus size={14} />
              New file
            </button>
          </form>
        </aside>
      ),
    },
    {
      id: 'editor',
      title: `${path || 'File viewer'}${dirty ? ' • unsaved' : ''}`,
      icon: <FileCode2 size={15} />,
      headerExtra: (
        <div className="toolbar file-viewer-controls">
          <div className="segmented-toggle" role="group" aria-label="Working file viewer mode">
            <button
              type="button"
              className={editorMode === 'source' ? 'active' : ''}
              onClick={() => setEditorMode('source')}
            >
              File
            </button>
            <button
              type="button"
              className={editorMode === 'diff' ? 'active' : ''}
              onClick={() => setEditorMode('diff')}
            >
              Diff
            </button>
          </div>
          {editorMode === 'diff' && !fileLoading && !error && (
            <div
              className="diff-nav-group"
              role="group"
              aria-label="Working diff change navigation"
            >
              <button
                type="button"
                className="dock-ctrl-btn"
                title="Previous change"
                aria-label="Previous change"
                disabled={diffChanges.count === 0}
                onClick={() => diffRef.current?.prevChange()}
              >
                <ArrowUp size={13} />
              </button>
              <span className="diff-nav-count">
                {diffChanges.count > 0
                  ? diffChanges.current > 0
                    ? `${diffChanges.current}/${diffChanges.count}`
                    : `${diffChanges.count}`
                  : '0'}
              </span>
              <button
                type="button"
                className="dock-ctrl-btn"
                title="Next change"
                aria-label="Next change"
                disabled={diffChanges.count === 0}
                onClick={() => diffRef.current?.nextChange()}
              >
                <ArrowDown size={13} />
              </button>
            </div>
          )}
          {editorMode === 'source' && !fileLoading && !error && path && (
            <button
              type="button"
              className={'secondary small ' + (showBlame ? 'active-filter-btn' : '')}
              aria-pressed={showBlame}
              title={showBlame ? 'Hide git blame annotations' : 'Show git blame annotations'}
              onClick={() => setShowBlame((v) => !v)}
            >
              <GitCommitHorizontal size={13} />
              Blame
            </button>
          )}
          {onFocusHistory && path && (
            <button
              type="button"
              className="secondary small"
              title={`Focus History on ${path}`}
              onClick={() => onFocusHistory(path)}
            >
              <History size={13} />
              History
            </button>
          )}
          <button
            disabled={busy || fileLoading || !path || !!error}
            onClick={async () => {
              if (await run('save', path, text)) setOriginal(text);
            }}
            className="primary small"
          >
            Save file
          </button>
          <button
            className="secondary small"
            disabled={busy || fileLoading || !snapshot.files.includes(path)}
            onClick={() =>
              confirm('Delete ' + path + ' from the working tree?') && run('remove', path)
            }
          >
            Delete
          </button>
        </div>
      ),
      content: error ? (
        <p className="error-inline">{error}</p>
      ) : fileLoading ? (
        <div className="panel-loading working-editor-loading">
          <LoaderCircle size={18} className="spin" />
          <span>Loading {path}…</span>
        </div>
      ) : editorMode === 'diff' ? (
        <div className="dock-diff-body">
          <Diff
            ref={diffRef}
            before={headText}
            after={text}
            path={path}
            height="100%"
            onChangesUpdate={setDiffChanges}
            review={{
              activeSession: activeReviewSession,
              originalComments: diffReviewComments.original,
              modifiedComments: diffReviewComments.modified,
              onAddComment: handleAddReviewComment,
              onUpdateComment: handleUpdateReviewComment,
              onDeleteComment: handleDeleteReviewComment,
            }}
          />
        </div>
      ) : (
        <div className="dock-diff-body">
          <Code
            value={text}
            onChange={setText}
            path={path}
            height="100%"
            review={{
              activeSession: activeReviewSession,
              comments: sourceReviewComments,
              onAddComment: handleAddReviewComment,
              onUpdateComment: handleUpdateReviewComment,
              onDeleteComment: handleDeleteReviewComment,
            }}
            blame={{
              enabled: showBlame,
              loading: blameLoading,
              lines: blameLines,
              onSelectCommit: onSelectCommit ? (oid) => onSelectCommit(oid, path) : undefined,
            }}
          />
        </div>
      ),
    },
    {
      id: 'staging',
      title: `Changes to commit (${changedStatusEntries.length})`,
      icon: <GitCommitHorizontal size={15} />,
      headerExtra: (
        <div className="toolbar">
          <div className="segmented-toggle" role="group" aria-label="Changes to commit view mode">
            <button
              type="button"
              className={stagingView === 'list' ? 'active' : ''}
              onClick={() => setStagingView('list')}
            >
              List
            </button>
            <button
              type="button"
              className={stagingView === 'tree' ? 'active' : ''}
              onClick={() => setStagingView('tree')}
            >
              Tree
            </button>
          </div>
          <button className="secondary small" disabled={busy} onClick={() => run('stage', '.')}>
            Stage all
          </button>
        </div>
      ),
      content: (
        <div className="staging dock-staging">
          <div className="staging-list">
            {changedStatusEntries.length === 0 ? (
              <p className="muted">Your working tree is clean. Save a file edit to begin.</p>
            ) : stagingView === 'tree' ? (
              <ChangedFilesTree
                items={changedStatusEntries}
                activePath={path}
                onSelect={(entry) => choose(entry.path, 'diff')}
                renderMeta={(entry) => (
                  <>
                    <span className="pill">
                      {entry.head !== entry.stage ? 'Staged' : 'Unstaged'}
                      {entry.work !== entry.stage && entry.head !== entry.stage
                        ? ' + new edits'
                        : ''}
                    </span>
                    <button
                      type="button"
                      className="stage-action-btn"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        run('stage', entry.path);
                      }}
                    >
                      Stage
                    </button>
                  </>
                )}
              />
            ) : (
              changedStatusEntries.map((s) => (
                <div className={'stage-row ' + (s.path === path ? 'active' : '')} key={s.path}>
                  <button
                    type="button"
                    className="stage-file-link"
                    onClick={() => choose(s.path, 'diff')}
                  >
                    <code>{s.path}</code>
                  </button>
                  <span className="pill">
                    {s.head !== s.stage ? 'Staged' : 'Unstaged'}
                    {s.work !== s.stage && s.head !== s.stage ? ' + new edits' : ''}
                  </span>
                  <button disabled={busy} onClick={() => run('stage', s.path)}>
                    Stage
                  </button>
                </div>
              ))
            )}
          </div>
          <form
            className="commit-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run('commit', message)) setMessage('');
            }}
          >
            <input
              aria-label="Commit message"
              placeholder="Describe what changed…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
            <button className="primary" disabled={busy}>
              Commit staged
            </button>
          </form>
        </div>
      ),
    },
  ];

  return (
    <DockWorkspace
      panels={workingPanels}
      storageKey="gitscope-working-dock-v1"
      defaultLayout={createDefaultWorkingLayout}
      presets={workingPresets}
    />
  );
}

interface TerminalSuggestion {
  insert: string;
  label: string;
  detail: string;
  kind: 'command' | 'flag' | 'branch' | 'tag' | 'commit' | 'file';
  addSpace?: boolean;
}

const TERMINAL_COMMANDS: {
  name: string;
  detail: string;
  serverOnly?: boolean;
}[] = [
  { name: 'status', detail: 'Show working tree status' },
  { name: 'log', detail: 'Show commit logs' },
  { name: 'branch', detail: 'List or create branches' },
  { name: 'checkout', detail: 'Switch branches or restore working tree' },
  { name: 'add', detail: 'Stage file contents to the index' },
  { name: 'commit', detail: 'Record changes to the repository' },
  { name: 'merge', detail: 'Join development histories together' },
  { name: 'cherry-pick', detail: 'Apply changes from an existing commit' },
  { name: 'tag', detail: 'Create or list tags' },
  { name: 'notes', detail: 'Show, add, or remove commit notes' },
  { name: 'submodule', detail: 'Initialize, update, or inspect submodules' },
  { name: 'diff', detail: 'Show changes between commits or working tree', serverOnly: true },
  { name: 'show', detail: 'Show commit metadata and diff', serverOnly: true },
  { name: 'switch', detail: 'Switch branches', serverOnly: true },
  { name: 'reset', detail: 'Reset current HEAD or unstage files', serverOnly: true },
  { name: 'restore', detail: 'Restore working tree files', serverOnly: true },
  { name: 'blame', detail: 'Show what revision and author modified each line', serverOnly: true },
  { name: 'rev-parse', detail: 'Resolve revision names to commit OIDs', serverOnly: true },
  {
    name: 'rev-list',
    detail: 'List commit objects in reverse chronological order',
    serverOnly: true,
  },
  { name: 'merge-base', detail: 'Find common ancestor between commits', serverOnly: true },
  { name: 'stash', detail: 'Stash changes in a dirty working directory', serverOnly: true },
  { name: 'fetch', detail: 'Download objects and refs from remote', serverOnly: true },
  {
    name: 'ls-files',
    detail: 'Show tracked files in the index and working tree',
    serverOnly: true,
  },
  { name: 'untangle', detail: 'Run git-untangle history reorganization', serverOnly: true },
  { name: 'mcs', detail: 'Derive or inspect Minimum Change Scripts', serverOnly: true },
  { name: 'review', detail: 'Manage code review notes', serverOnly: true },
  { name: 'help', detail: 'List supported Git commands' },
];

function getTerminalSuggestions(
  rawInput: string,
  snapshot: Snapshot,
  isServerMode: boolean
): { prefix: string; items: TerminalSuggestion[] } {
  const leadingSpaces = rawInput.match(/^\s*/)?.[0] ?? '';
  let body = rawInput.slice(leadingSpaces.length);
  let gitPrefix = '';
  if (/^git\s+/i.test(body)) {
    const m = body.match(/^git\s+/i)!;
    gitPrefix = m[0];
    body = body.slice(gitPrefix.length);
  }

  const endsWithSpace = /\s$/.test(body);
  const parts = body.trim() ? body.trim().split(/\s+/) : [];
  const availableCommands = TERMINAL_COMMANDS.filter((c) => isServerMode || !c.serverOnly);

  // Completing the first token (git subcommand)
  if (parts.length === 0 || (parts.length === 1 && !endsWithSpace)) {
    const partial = (parts[0] || '').toLowerCase();
    const prefix = leadingSpaces + gitPrefix;
    const items: TerminalSuggestion[] = availableCommands
      .filter((c) => !partial || c.name.startsWith(partial))
      .map((c) => ({
        insert: c.name,
        label: c.name,
        detail: c.detail,
        kind: 'command',
        addSpace: !['status', 'help'].includes(c.name),
      }));
    return { prefix, items: items.slice(0, 12) };
  }

  // Completing subsequent argument tokens
  const sub = parts[0].toLowerCase();
  const currentToken = endsWithSpace ? '' : parts[parts.length - 1];
  const currentLower = currentToken.toLowerCase();
  const prefix = endsWithSpace
    ? rawInput
    : rawInput.slice(0, rawInput.length - currentToken.length);

  const candidates: TerminalSuggestion[] = [];
  const addBranches = () => {
    for (const b of snapshot.branches) {
      candidates.push({
        insert: b.name,
        label: b.name,
        detail: `branch · ${b.oid.slice(0, 7)}`,
        kind: 'branch',
        addSpace: false,
      });
    }
  };
  const addTags = () => {
    for (const t of snapshot.tags) {
      candidates.push({
        insert: t.name,
        label: t.name,
        detail: `tag · ${t.oid.slice(0, 7)}`,
        kind: 'tag',
        addSpace: false,
      });
    }
  };
  const addCommits = (limit = 8) => {
    for (const c of snapshot.commits.slice(0, limit)) {
      const short = c.oid.slice(0, 7);
      candidates.push({
        insert: short,
        label: short,
        detail: c.message.split('\n')[0] || 'commit',
        kind: 'commit',
        addSpace: false,
      });
    }
  };
  const addFiles = (includeDot = false) => {
    if (includeDot) {
      candidates.push({
        insert: '.',
        label: '.',
        detail: 'Stage all changes',
        kind: 'file',
        addSpace: false,
      });
    }
    const dirtyPaths = new Set(
      snapshot.status.filter((s) => s.head !== s.work || s.work !== s.stage).map((s) => s.path)
    );
    for (const p of dirtyPaths) {
      candidates.push({
        insert: p,
        label: p,
        detail: 'modified',
        kind: 'file',
        addSpace: false,
      });
    }
    for (const p of snapshot.files) {
      if (!dirtyPaths.has(p)) {
        candidates.push({
          insert: p,
          label: p,
          detail: 'file',
          kind: 'file',
          addSpace: false,
        });
      }
    }
  };

  switch (sub) {
    case 'checkout':
    case 'switch':
    case 'merge':
    case 'branch':
      addBranches();
      if (sub !== 'branch') {
        candidates.push({
          insert: 'HEAD',
          label: 'HEAD',
          detail: 'Current commit',
          kind: 'branch',
          addSpace: false,
        });
        addTags();
      }
      break;
    case 'cherry-pick':
      addCommits(12);
      break;
    case 'add':
      addFiles(true);
      break;
    case 'restore':
    case 'blame':
      addFiles(false);
      break;
    case 'commit':
      candidates.push(
        {
          insert: '-m "',
          label: '-m "..."',
          detail: 'Commit with message',
          kind: 'flag',
          addSpace: false,
        },
        ...(isServerMode
          ? [
              {
                insert: '--amend',
                label: '--amend',
                detail: 'Amend previous commit',
                kind: 'flag' as const,
                addSpace: true,
              },
            ]
          : [])
      );
      break;
    case 'status':
      candidates.push(
        {
          insert: '--short',
          label: '--short',
          detail: 'Short format output',
          kind: 'flag',
          addSpace: false,
        },
        {
          insert: '-sb',
          label: '-sb',
          detail: 'Short format with branch',
          kind: 'flag',
          addSpace: false,
        }
      );
      break;
    case 'log':
      candidates.push(
        {
          insert: '--oneline',
          label: '--oneline',
          detail: 'One commit per line',
          kind: 'flag',
          addSpace: true,
        },
        {
          insert: '-n 10',
          label: '-n 10',
          detail: 'Limit to 10 commits',
          kind: 'flag',
          addSpace: true,
        },
        {
          insert: '--stat',
          label: '--stat',
          detail: 'Include diffstat',
          kind: 'flag',
          addSpace: true,
        }
      );
      addBranches();
      break;
    case 'diff':
      candidates.push(
        {
          insert: '--stat',
          label: '--stat',
          detail: 'Show diffstat summary',
          kind: 'flag',
          addSpace: true,
        },
        {
          insert: '--staged',
          label: '--staged',
          detail: 'Show staged changes',
          kind: 'flag',
          addSpace: true,
        }
      );
      addBranches();
      addFiles(false);
      break;
    case 'show':
    case 'rev-parse':
    case 'rev-list':
    case 'merge-base':
      candidates.push({
        insert: 'HEAD',
        label: 'HEAD',
        detail: 'Current commit',
        kind: 'branch',
        addSpace: false,
      });
      addBranches();
      addTags();
      addCommits(8);
      break;
    case 'tag':
      candidates.push({
        insert: '-l',
        label: '-l',
        detail: 'List tags',
        kind: 'flag',
        addSpace: false,
      });
      addTags();
      break;
    case 'notes':
      if (parts.length === 1 || (parts.length === 2 && !endsWithSpace)) {
        candidates.push(
          {
            insert: 'show',
            label: 'show',
            detail: 'Show notes for commit',
            kind: 'command',
            addSpace: true,
          },
          {
            insert: 'add -m "',
            label: 'add -m "..."',
            detail: 'Add note to commit',
            kind: 'command',
            addSpace: false,
          },
          {
            insert: 'remove',
            label: 'remove',
            detail: 'Remove note from commit',
            kind: 'command',
            addSpace: true,
          },
          {
            insert: '--ref=',
            label: '--ref=<name>',
            detail: 'Target a specific notes ref',
            kind: 'flag',
            addSpace: false,
          }
        );
      } else {
        candidates.push({
          insert: 'HEAD',
          label: 'HEAD',
          detail: 'Current commit',
          kind: 'branch',
          addSpace: false,
        });
        addCommits(8);
      }
      break;
    case 'submodule':
      if (parts.length === 1 || (parts.length === 2 && !endsWithSpace)) {
        candidates.push(
          {
            insert: 'status',
            label: 'status',
            detail: 'Show status of submodules',
            kind: 'command',
            addSpace: false,
          },
          {
            insert: 'init',
            label: 'init',
            detail: 'Register submodules in .git/config',
            kind: 'command',
            addSpace: true,
          },
          {
            insert: 'sync',
            label: 'sync',
            detail: 'Sync submodule URLs from .gitmodules',
            kind: 'command',
            addSpace: true,
          },
          {
            insert: 'update',
            label: 'update',
            detail: 'Clone or update submodules',
            kind: 'command',
            addSpace: true,
          },
          {
            insert: 'add',
            label: 'add',
            detail: 'Add a new submodule',
            kind: 'command',
            addSpace: true,
          },
          {
            insert: 'deinit',
            label: 'deinit',
            detail: 'Unregister and remove a submodule',
            kind: 'command',
            addSpace: true,
          }
        );
      } else if (parts[1] === 'update') {
        candidates.push(
          {
            insert: '--init',
            label: '--init',
            detail: 'Initialize uninitialized submodules',
            kind: 'flag',
            addSpace: true,
          },
          {
            insert: '--remote',
            label: '--remote',
            detail: 'Update to latest remote branch commit',
            kind: 'flag',
            addSpace: true,
          },
          {
            insert: '--recursive',
            label: '--recursive',
            detail: 'Recurse into nested submodules',
            kind: 'flag',
            addSpace: true,
          }
        );
      } else if (parts[1] === 'status' || parts[1] === 'sync') {
        candidates.push({
          insert: '--recursive',
          label: '--recursive',
          detail: 'Recurse into nested submodules',
          kind: 'flag',
          addSpace: false,
        });
      } else if (parts[1] === 'add') {
        candidates.push({
          insert: '-b',
          label: '-b <branch>',
          detail: 'Track a specific branch',
          kind: 'flag',
          addSpace: true,
        });
      }
      break;
    case 'stash':
      candidates.push(
        {
          insert: 'list',
          label: 'list',
          detail: 'List stash entries',
          kind: 'command',
          addSpace: false,
        },
        {
          insert: 'push',
          label: 'push',
          detail: 'Save local modifications',
          kind: 'command',
          addSpace: false,
        },
        {
          insert: 'pop',
          label: 'pop',
          detail: 'Apply and remove latest stash',
          kind: 'command',
          addSpace: false,
        },
        {
          insert: 'apply',
          label: 'apply',
          detail: 'Apply stash without removing',
          kind: 'command',
          addSpace: false,
        },
        {
          insert: 'drop',
          label: 'drop',
          detail: 'Remove a stash entry',
          kind: 'command',
          addSpace: false,
        }
      );
      break;
    case 'review':
      candidates.push(
        {
          insert: 'list',
          label: 'list',
          detail: 'List review sessions',
          kind: 'command',
          addSpace: false,
        },
        {
          insert: 'start',
          label: 'start',
          detail: 'Start a review session',
          kind: 'command',
          addSpace: true,
        },
        {
          insert: 'show',
          label: 'show',
          detail: 'Show review comments',
          kind: 'command',
          addSpace: true,
        }
      );
      break;
    default:
      break;
  }

  const filtered = candidates.filter(
    (c) =>
      !currentLower ||
      c.label.toLowerCase().includes(currentLower) ||
      c.insert.toLowerCase().includes(currentLower)
  );
  return { prefix, items: filtered.slice(0, 12) };
}

export function Terminal({
  snapshot,
  isServerMode,
  run,
  busy,
}: {
  snapshot: Snapshot;
  isServerMode: boolean;
  run: Run;
  busy: boolean;
}) {
  const [input, setInput] = useState(''),
    [lines, setLines] = useState([
      {
        command: 'Welcome to the GitScope terminal',
        output:
          'A controlled Git interface, not a system shell. Type a git subcommand directly (no need to type "git ") or type help.\nChanges are real and local to the selected workspace.',
      },
    ]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);

  const { prefix, items: suggestions } = useMemo(
    () => getTerminalSuggestions(input, snapshot, isServerMode),
    [input, snapshot, isServerMode]
  );

  useEffect(() => {
    setActiveIndex(-1);
  }, [input]);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [lines]);

  const applySuggestion = (s: TerminalSuggestion) => {
    const next = `${prefix}${s.insert}${s.addSpace ? ' ' : ''}`;
    setInput(next);
    setActiveIndex(-1);
    setDropdownOpen(true);
    inputRef.current?.focus();
  };

  const showDropdown = dropdownOpen && suggestions.length > 0;

  return (
    <section className="terminal-view">
      <div className="panel-heading">
        <h2>
          <TerminalSquare />
          Git terminal
        </h2>
        <button onClick={() => setLines([])}>Clear output</button>
      </div>
      <div className="terminal-output" aria-live="polite" ref={outputRef}>
        {lines.map((l, i) => (
          <div key={i}>
            <p>
              <span>❯</span> {l.command}
            </p>
            <pre>{l.output}</pre>
          </div>
        ))}
      </div>
      <form
        className="terminal-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const trimmed = input.trim();
          if (!trimmed) return;
          const withoutGit = trimmed.replace(/^git\s+/i, '');
          const isHelp = withoutGit.toLowerCase() === 'help';
          const commandToRun = isHelp ? 'help' : `git ${withoutGit}`;
          const displayCommand = isHelp ? 'help' : `git ${withoutGit}`;
          setInput('');
          setDropdownOpen(false);
          setActiveIndex(-1);
          const result = await run('terminal', commandToRun);
          setLines((l) => [
            ...l,
            {
              command: displayCommand,
              output: result === undefined ? 'Command failed — see error message.' : String(result),
            },
          ]);
        }}
      >
        <span className="terminal-prompt" aria-hidden="true">
          <span>❯</span>
          <code>git</code>
        </span>
        <div className="terminal-input-wrap">
          {showDropdown && (
            <ul
              className="terminal-autocomplete"
              role="listbox"
              aria-label="Git command suggestions"
            >
              {suggestions.map((s, idx) => (
                <li
                  key={`${s.kind}-${s.label}`}
                  role="option"
                  aria-selected={idx === activeIndex}
                  className={'terminal-ac-item ' + (idx === activeIndex ? 'active' : '')}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySuggestion(s);
                  }}
                >
                  <code className="terminal-ac-label">{s.label}</code>
                  <span className="terminal-ac-detail">{s.detail}</span>
                  <span className={`terminal-ac-kind ${s.kind}`}>{s.kind}</span>
                </li>
              ))}
            </ul>
          )}
          <input
            ref={inputRef}
            aria-label="Git command"
            autoComplete="off"
            spellCheck={false}
            value={input}
            onFocus={() => setDropdownOpen(true)}
            onBlur={() => setDropdownOpen(false)}
            onChange={(e) => {
              setInput(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (!showDropdown) {
                if (e.key === 'ArrowDown' && suggestions.length > 0) {
                  e.preventDefault();
                  setDropdownOpen(true);
                  setActiveIndex(0);
                }
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => (i + 1) % suggestions.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
              } else if (e.key === 'Tab') {
                e.preventDefault();
                const target = suggestions[activeIndex >= 0 ? activeIndex : 0];
                if (target) applySuggestion(target);
              } else if (e.key === 'Enter' && activeIndex >= 0) {
                e.preventDefault();
                const target = suggestions[activeIndex];
                if (target) applySuggestion(target);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDropdownOpen(false);
                setActiveIndex(-1);
              }
            }}
            placeholder="status, log, branch, checkout …"
          />
        </div>
        <button className="primary" disabled={busy}>
          Run command
        </button>
      </form>
    </section>
  );
}
