import { useState, useEffect, useMemo } from "react";
import {
  ArrowUp,
  ArrowDown,
  RotateCcw,
  FlaskConical,
  TerminalSquare,
  FileCode2,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Plus,
} from "lucide-react";
import { rpc } from "./store";
import { Code } from "./Editor";
import { createLogger, formatError } from "./logger";
import type { Snapshot } from "./types";

const log = createLogger("panels");
type Run = (method: string, ...args: any[]) => Promise<any>;

type FileTreeNode =
  | { kind: "dir"; name: string; path: string; children: FileTreeNode[] }
  | { kind: "file"; name: string; path: string };

function buildFileTree(files: string[]): FileTreeNode[] {
  type DirMap = Map<
    string,
    { kind: "dir"; name: string; path: string; map: DirMap; files: FileTreeNode[] }
  >;
  const rootMap: DirMap = new Map();
  const rootFiles: FileTreeNode[] = [];

  for (const fullPath of files) {
    const parts = fullPath.split("/").filter(Boolean);
    if (!parts.length) continue;
    let currentMap = rootMap;
    let currentFiles = rootFiles;
    let prefix = "";

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      prefix = prefix ? `${prefix}/${part}` : part;
      if (i === parts.length - 1) {
        currentFiles.push({ kind: "file", name: part, path: fullPath });
      } else {
        let dir = currentMap.get(part);
        if (!dir) {
          dir = {
            kind: "dir",
            name: part,
            path: prefix,
            map: new Map(),
            files: [],
          };
          currentMap.set(part, dir);
        }
        currentMap = dir.map;
        currentFiles = dir.files;
      }
    }
  }

  const toSortedNodes = (map: DirMap, fileNodes: FileTreeNode[]): FileTreeNode[] => {
    const dirs: FileTreeNode[] = [...map.values()]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
      .map((d) => ({
        kind: "dir",
        name: d.name,
        path: d.path,
        children: toSortedNodes(d.map, d.files),
      }));
    const sortedFiles = [...fileNodes].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
    return [...dirs, ...sortedFiles];
  };

  return toSortedNodes(rootMap, rootFiles);
}

function collectAllDirPaths(nodes: FileTreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.kind === "dir") {
      out.push(node.path);
      collectAllDirPaths(node.children, out);
    }
  }
  return out;
}

function ancestorDirs(filePath: string): string[] {
  const parts = filePath.split("/").filter(Boolean);
  const dirs: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) {
    dirs.push(parts.slice(0, i + 1).join("/"));
  }
  return dirs;
}

export function Changes({
  snapshot,
  run,
  busy,
  initialFile,
  onFileChange,
}: {
  snapshot: Snapshot;
  run: Run;
  busy: boolean;
  initialFile?: string;
  onFileChange?: (path: string) => void;
}) {
  const [path, setPath] = useState(
      () =>
        (initialFile && snapshot.files.includes(initialFile)
          ? initialFile
          : snapshot.files[0]) || "README.md",
    ),
    [text, setText] = useState(""),
    [original, setOriginal] = useState(""),
    [message, setMessage] = useState(""),
    [newPath, setNewPath] = useState(""),
    [error, setError] = useState("");

  const tree = useMemo(() => buildFileTree(snapshot.files), [snapshot.files]);
  const allDirPaths = useMemo(() => collectAllDirPaths(tree), [tree]);

  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => {
    if (snapshot.files.length <= 60) {
      return new Set(allDirPaths);
    }
    const initial = new Set<string>(ancestorDirs(path));
    for (const node of tree) {
      if (node.kind === "dir") initial.add(node.path);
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
          ? "U"
          : entry.head !== entry.stage && entry.work === entry.stage
            ? "S"
            : "M";
      map.set(entry.path, badge);
      for (const dir of ancestorDirs(entry.path)) {
        dirs.add(dir);
      }
    }
    return { statusByPath: map, dirtyDirs: dirs };
  }, [snapshot.status]);

  useEffect(() => {
    if (
      initialFile &&
      snapshot.files.includes(initialFile) &&
      initialFile !== path
    ) {
      setPath(initialFile);
    }
  }, [initialFile]);

  useEffect(() => {
    let active = true;
    rpc<string>("file", path)
      .then((t) => {
        if (active) {
          setText(t);
          setOriginal(t);
          setError("");
        }
      })
      .catch((e) => {
        log.warn("Failed to read working file", {
          path,
          error: formatError(e),
        });
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, snapshot.id]);

  const dirty = text !== original;
  const choose = (p: string) => {
    if (dirty && !confirm("Discard unsaved editor changes?")) return;
    setPath(p);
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

  const allExpanded =
    allDirPaths.length > 0 && allDirPaths.every((d) => expandedDirs.has(d));

  const renderNodes = (nodes: FileTreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.kind === "dir") {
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
            {isOpen && (
              <div className="tree-children">
                {renderNodes(node.children, depth + 1)}
              </div>
            )}
          </div>
        );
      }
      const badge = statusByPath.get(node.path);
      return (
        <button
          type="button"
          key={node.path}
          className={"tree-row tree-file " + (node.path === path ? "active" : "")}
          style={{ paddingLeft: 24 + depth * 14 }}
          title={node.path}
          onClick={() => choose(node.path)}
        >
          <FileCode2 size={14} />
          <span className="tree-name">{node.name}</span>
          {badge && <em className="tree-badge">{badge}</em>}
        </button>
      );
    });

  return (
    <div className="changes-grid">
      <aside className="file-sidebar">
        <div className="file-sidebar-header">
          <h3>
            Working files <span>{snapshot.files.length}</span>
          </h3>
          {allDirPaths.length > 0 && (
            <button
              type="button"
              className="tree-toggle-all"
              title={allExpanded ? "Collapse all folders" : "Expand all folders"}
              onClick={() =>
                setExpandedDirs(allExpanded ? new Set() : new Set(allDirPaths))
              }
            >
              {allExpanded ? "Collapse" : "Expand"}
            </button>
          )}
        </div>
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
            run("save", newPath, "").then((s) => {
              if (s) {
                setPath(newPath);
                onFileChange?.(newPath);
                setNewPath("");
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
        <div className="note">
          Files stay in this browser. Export a ZIP backup before clearing site
          data.
        </div>
      </aside>
      <section className="working-editor">
        <div className="panel-heading">
          <span>
            <FileCode2 size={15} />
            {path}
            {dirty && " • unsaved"}
          </span>
          <div>
            <button
              disabled={busy || !path || !!error}
              onClick={async () => {
                if (await run("save", path, text)) setOriginal(text);
              }}
              className="primary"
            >
              Save file
            </button>
            <button
              className="secondary"
              disabled={busy || !snapshot.files.includes(path)}
              onClick={() =>
                confirm("Delete " + path + " from the working tree?") &&
                run("remove", path)
              }
            >
              Delete
            </button>
          </div>
        </div>
        {error ? (
          <p className="error-inline">{error}</p>
        ) : (
          <Code value={text} onChange={setText} path={path} height="350px" />
        )}
        <div className="staging">
          <div className="panel-heading">
            <h3>Changes to commit</h3>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => run("stage", ".")}
            >
              Stage all
            </button>
          </div>
          {snapshot.status
            .filter((s) => s.head !== s.work || s.work !== s.stage)
            .map((s) => (
              <div className="stage-row" key={s.path}>
                <code>{s.path}</code>
                <span className="pill">
                  {s.head !== s.stage ? "Staged" : "Unstaged"}
                  {s.work !== s.stage && s.head !== s.stage
                    ? " + new edits"
                    : ""}
                </span>
                <button disabled={busy} onClick={() => run("stage", s.path)}>
                  Stage
                </button>
              </div>
            ))}
          {!snapshot.status.some(
            (s) => s.head !== s.work || s.work !== s.stage,
          ) && (
            <p className="muted">
              Your working tree is clean. Save a file edit to begin.
            </p>
          )}
          <form
            className="commit-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run("commit", message)) setMessage("");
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
      </section>
    </div>
  );
}

export function Simulator({ snapshot }: { snapshot: Snapshot }) {
  const originals = snapshot.commits
    .filter((c) => c.parents.length === 1)
    .slice(0, 8)
    .reverse();
  const [plan, setPlan] = useState(() =>
    originals.map((c) => ({ ...c, action: "pick" })),
  );
  const move = (i: number, d: number) => {
    setPlan((p) => {
      const next = [...p];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  };
  const output = plan.reduce<{ label: string; source: string[] }[]>(
    (out, c) => {
      if (c.action === "drop") return out;
      if (c.action === "squash" && out.length) {
        out[out.length - 1].label += " + " + c.message;
        out[out.length - 1].source.push(c.oid);
      } else out.push({ label: c.message, source: [c.oid] });
      return out;
    },
    [],
  );
  return (
    <div>
      <div className="feature-intro">
        <div className="intro-icon violet">
          <RotateCcw />
        </div>
        <div>
          <span className="eyebrow">SAFE HISTORY REWRITE SIMULATOR</span>
          <h2>Plan the history you want to tell.</h2>
          <p>
            A conceptual plan using up to eight single-parent commits from this
            graph. Does not replay patches, detect reorder conflicts or modify
            Git objects.
          </p>
        </div>
      </div>
      <div className="simulation-label">
        <FlaskConical size={18} />
        SIMULATION ONLY — these are virtual nodes, not new commit hashes.
      </div>
      <div className="simulation-grid">
        <section className="panel">
          <div className="panel-heading">
            <h3>Rebase plan</h3>
            <button
              onClick={() =>
                setPlan(originals.map((c) => ({ ...c, action: "pick" })))
              }
            >
              Reset plan
            </button>
          </div>
          {plan.map((c, i) => (
            <div className="plan-row" key={c.oid}>
              <select
                aria-label={"Action for " + c.message}
                value={c.action}
                onChange={(e) =>
                  setPlan((p) =>
                    p.map((v, j) =>
                      j === i ? { ...v, action: e.target.value } : v,
                    ),
                  )
                }
              >
                <option>pick</option>
                <option disabled={i === 0}>squash</option>
                <option>drop</option>
              </select>
              <span>
                <code>{c.oid.slice(0, 7)}</code>
                <b>{c.message}</b>
              </span>
              <button
                aria-label="Move commit up"
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                <ArrowUp size={15} />
              </button>
              <button
                aria-label="Move commit down"
                disabled={i === plan.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={15} />
              </button>
            </div>
          ))}
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h3>Resulting virtual history</h3>
            <span>{output.length} nodes</span>
          </div>
          <div className="virtual-graph">
            {output.map((o, i) => (
              <div key={i}>
                <span className="virtual-dot" />
                <code>V{i + 1}</code>
                <span>
                  <b>{o.label}</b>
                  <small>
                    {o.source.length} source commit
                    {o.source.length > 1 ? "s" : ""}
                  </small>
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Terminal({ run, busy }: { run: Run; busy: boolean }) {
  const [input, setInput] = useState(""),
    [lines, setLines] = useState([
      {
        command: "Welcome to the GitScope terminal",
        output:
          "A controlled Git interface, not a system shell. Type help for commands.\nChanges are real and local to the selected workspace.",
      },
    ]);
  return (
    <section className="terminal-view">
      <div className="panel-heading">
        <h2>
          <TerminalSquare />
          Git terminal
        </h2>
        <button onClick={() => setLines([])}>Clear output</button>
      </div>
      <div className="terminal-output" aria-live="polite">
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
        onSubmit={async (e) => {
          e.preventDefault();
          const command = input;
          if (!command.trim()) return;
          setInput("");
          const result = await run("terminal", command);
          setLines((l) => [
            ...l,
            {
              command,
              output:
                result === undefined
                  ? "Command failed — see error message."
                  : String(result),
            },
          ]);
        }}
      >
        <span>❯</span>
        <input
          aria-label="Git command"
          autoComplete="off"
          spellCheck={false}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="git log"
        />
        <button className="primary" disabled={busy}>
          Run command
        </button>
      </form>
    </section>
  );
}
