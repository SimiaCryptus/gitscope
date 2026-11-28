import { useState, useMemo, useEffect, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
} from "lucide-react";

export type FileTreeNode =
  | { kind: "dir"; name: string; path: string; children: FileTreeNode[] }
  | { kind: "file"; name: string; path: string };

export function buildFileTree(files: string[]): FileTreeNode[] {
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

export function collectAllDirPaths(
  nodes: FileTreeNode[],
  out: string[] = [],
): string[] {
  for (const node of nodes) {
    if (node.kind === "dir") {
      out.push(node.path);
      collectAllDirPaths(node.children, out);
    }
  }
  return out;
}

export function ancestorDirs(filePath: string): string[] {
  const parts = filePath.split("/").filter(Boolean);
  const dirs: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) {
    dirs.push(parts.slice(0, i + 1).join("/"));
  }
  return dirs;
}

export function ChangedFilesTree<T extends { path: string }>({
  items,
  activePath,
  onSelect,
  renderMeta,
}: {
  items: T[];
  activePath?: string;
  onSelect: (item: T) => void;
  renderMeta?: (item: T) => ReactNode;
}) {
  const itemByPath = useMemo(
    () => new Map(items.map((item) => [item.path, item])),
    [items],
  );
  const tree = useMemo(
    () => buildFileTree(items.map((i) => i.path)),
    [items],
  );
  const allDirs = useMemo(() => collectAllDirPaths(tree), [tree]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(allDirs));

  useEffect(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const dir of allDirs) {
        if (!next.has(dir)) {
          next.add(dir);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [allDirs]);

  const toggle = (dirPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const renderNodes = (nodes: FileTreeNode[], depth = 0): ReactNode =>
    nodes.map((node) => {
      if (node.kind === "dir") {
        const isOpen = expanded.has(node.path);
        return (
          <div className="tree-group" key={node.path}>
            <button
              type="button"
              className="tree-row tree-dir"
              style={{ paddingLeft: 6 + depth * 14 }}
              aria-expanded={isOpen}
              title={node.path}
              onClick={() => toggle(node.path)}
            >
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {isOpen ? (
                <FolderOpen size={13} className="tree-folder-icon" />
              ) : (
                <Folder size={13} className="tree-folder-icon" />
              )}
              <span className="tree-name">{node.name}</span>
            </button>
            {isOpen && (
              <div className="tree-children">
                {renderNodes(node.children, depth + 1)}
              </div>
            )}
          </div>
        );
      }
      const item = itemByPath.get(node.path);
      if (!item) return null;
      return (
        <div
          key={node.path}
          className={
            "changed-tree-row " + (node.path === activePath ? "active" : "")
          }
          style={{ paddingLeft: 20 + depth * 14 }}
        >
          <button
            type="button"
            className="changed-tree-file-btn"
            title={node.path}
            onClick={() => onSelect(item)}
          >
            <FileCode2 size={13} />
            <span className="tree-name">{node.name}</span>
          </button>
          {renderMeta && (
            <span className="changed-tree-meta">{renderMeta(item)}</span>
          )}
        </div>
      );
    });

  return (
    <div className="changed-files-tree" role="tree">
      {renderNodes(tree)}
    </div>
  );
}
