import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import {
  GripVertical,
  Maximize2,
  Minimize2,
  PanelBottom,
  Columns3,
  Rows3,
  RotateCcw,
  ArrowUpRight,
  Pin,
  X,
  Plus,
} from "lucide-react";

export interface DockPanelConfig {
  id: string;
  title: string;
  icon?: ReactNode;
  headerExtra?: ReactNode;
  content: ReactNode;
  defaultHidden?: boolean;
}

export interface DockLayoutPreset {
  label: string;
  title: string;
  icon: ReactNode;
  layout: () => LayoutNode;
}

export type LayoutNode =
  | { type: "panel"; id: string }
  | {
      type: "split";
      id: string;
      direction: "row" | "column";
      ratio: number;
      a: LayoutNode;
      b: LayoutNode;
    };

export interface FloatingWindow {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
}

type DropZone = "left" | "right" | "top" | "bottom" | "center";

interface PersistedLayout {
  root: LayoutNode | null;
  floating: FloatingWindow[];
  hidden?: string[];
}

function uid() {
  return "s_" + Math.random().toString(36).slice(2, 9);
}

export function createDefaultHistoryLayout(): LayoutNode {
  return {
    type: "split",
    id: "root-col",
    direction: "column",
    ratio: 0.56,
    a: {
      type: "split",
      id: "top-row",
      direction: "row",
      ratio: 0.68,
      a: { type: "panel", id: "graph" },
      b: { type: "panel", id: "inspector" },
    },
    b: { type: "panel", id: "diff" },
  };
}

function createColumnsLayout(): LayoutNode {
  return {
    type: "split",
    id: "cols-outer",
    direction: "row",
    ratio: 0.4,
    a: { type: "panel", id: "graph" },
    b: {
      type: "split",
      id: "cols-inner",
      direction: "row",
      ratio: 0.38,
      a: { type: "panel", id: "inspector" },
      b: { type: "panel", id: "diff" },
    },
  };
}

function createStackedLayout(): LayoutNode {
  return {
    type: "split",
    id: "stack-outer",
    direction: "column",
    ratio: 0.4,
    a: { type: "panel", id: "graph" },
    b: {
      type: "split",
      id: "stack-inner",
      direction: "column",
      ratio: 0.42,
      a: { type: "panel", id: "inspector" },
      b: { type: "panel", id: "diff" },
    },
  };
}

function collectIds(node: LayoutNode | null, out = new Set<string>()): Set<string> {
  if (!node) return out;
  if (node.type === "panel") {
    out.add(node.id);
  } else {
    collectIds(node.a, out);
    collectIds(node.b, out);
  }
  return out;
}

function removePanel(node: LayoutNode | null, id: string): LayoutNode | null {
  if (!node) return null;
  if (node.type === "panel") return node.id === id ? null : node;
  const a = removePanel(node.a, id);
  const b = removePanel(node.b, id);
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  if (a === node.a && b === node.b) return node;
  return { ...node, a, b };
}

function swapPanels(node: LayoutNode, idA: string, idB: string): LayoutNode {
  if (node.type === "panel") {
    if (node.id === idA) return { type: "panel", id: idB };
    if (node.id === idB) return { type: "panel", id: idA };
    return node;
  }
  return {
    ...node,
    a: swapPanels(node.a, idA, idB),
    b: swapPanels(node.b, idA, idB),
  };
}

function insertRelative(
  node: LayoutNode,
  targetId: string,
  insertId: string,
  zone: Exclude<DropZone, "center">,
): LayoutNode {
  if (node.type === "panel") {
    if (node.id !== targetId) return node;
    const direction = zone === "left" || zone === "right" ? "row" : "column";
    const inserted: LayoutNode = { type: "panel", id: insertId };
    const before = zone === "left" || zone === "top";
    return {
      type: "split",
      id: uid(),
      direction,
      ratio: 0.5,
      a: before ? inserted : node,
      b: before ? node : inserted,
    };
  }
  return {
    ...node,
    a: insertRelative(node.a, targetId, insertId, zone),
    b: insertRelative(node.b, targetId, insertId, zone),
  };
}

function updateSplitRatio(
  node: LayoutNode | null,
  splitId: string,
  ratio: number,
): LayoutNode | null {
  if (!node) return null;
  if (node.type === "panel") return node;
  if (node.id === splitId) {
    return { ...node, ratio: Math.min(0.85, Math.max(0.15, ratio)) };
  }
  const a = updateSplitRatio(node.a, splitId, ratio);
  const b = updateSplitRatio(node.b, splitId, ratio);
  if (a === node.a && b === node.b) return node;
  return { ...node, a: a!, b: b! };
}

function loadPersistedLayout(
  storageKey: string,
  expectedIds: string[],
): PersistedLayout | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedLayout;
    const present = collectIds(parsed.root);
    const floating = Array.isArray(parsed.floating) ? parsed.floating : [];
    const hidden = Array.isArray(parsed.hidden) ? parsed.hidden : [];
    for (const f of floating) {
      if (present.has(f.id)) return null;
      present.add(f.id);
    }
    for (const h of hidden) {
      if (present.has(h)) return null;
      present.add(h);
    }
    if (
      present.size !== expectedIds.length ||
      expectedIds.some((id) => !present.has(id))
    ) {
      return null;
    }
    return { root: parsed.root, floating, hidden };
  } catch {
    return null;
  }
}

export function DockWorkspace({
  panels,
  storageKey = "gitscope-history-dock-v2",
  defaultLayout = createDefaultHistoryLayout,
  presets,
}: {
  panels: DockPanelConfig[];
  storageKey?: string;
  defaultLayout?: () => LayoutNode;
  presets?: DockLayoutPreset[];
}) {
  const panelMap = new Map(panels.map((p) => [p.id, p]));
  const expectedIds = panels.map((p) => p.id);
  const defaultHiddenIds = panels
    .filter((p) => p.defaultHidden)
    .map((p) => p.id);

  const [root, setRoot] = useState<LayoutNode | null>(() => {
    const saved = loadPersistedLayout(storageKey, expectedIds);
    return saved ? saved.root : defaultLayout();
  });
  const [floating, setFloating] = useState<FloatingWindow[]>(() => {
    const saved = loadPersistedLayout(storageKey, expectedIds);
    return saved ? saved.floating : [];
  });
  const [hidden, setHidden] = useState<string[]>(() => {
    const saved = loadPersistedLayout(storageKey, expectedIds);
    return saved ? saved.hidden || [] : defaultHiddenIds;
  });
  const [maximizedId, setMaximizedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    zone: DropZone;
  } | null>(null);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 768,
  );
  const zCounter = useRef(60);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ root, floating, hidden }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [root, floating, hidden, storageKey]);

  const applyPreset = (nextRoot: LayoutNode) => {
    setRoot(nextRoot);
    setFloating([]);
    setHidden(defaultHiddenIds);
    setMaximizedId(null);
  };

  const hidePanel = (id: string) => {
    setRoot((prev) => removePanel(prev, id));
    setFloating((prev) => prev.filter((f) => f.id !== id));
    setHidden((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setMaximizedId((cur) => (cur === id ? null : cur));
  };

  const showPanel = (id: string) => {
    setHidden((prev) => prev.filter((h) => h !== id));
    setRoot((prev) => {
      if (!prev) return { type: "panel", id };
      return {
        type: "split",
        id: uid(),
        direction: "column",
        ratio: 0.24,
        a: { type: "panel", id },
        b: prev,
      };
    });
  };

  const floatPanel = (id: string) => {
    if (floating.some((f) => f.id === id)) return;
    setRoot((prev) => removePanel(prev, id));
    setMaximizedId((cur) => (cur === id ? null : cur));
    const offset = (floating.length % 4) * 28;
    const width = Math.min(620, Math.max(360, window.innerWidth * 0.45));
    const height = Math.min(480, Math.max(300, window.innerHeight * 0.5));
    const x = Math.max(24, Math.round((window.innerWidth - width) / 2 + offset));
    const y = Math.max(76, Math.round((window.innerHeight - height) / 2 + offset));
    setFloating((prev) => [
      ...prev,
      { id, x, y, width, height, z: ++zCounter.current },
    ]);
  };

  const dockFloatingPanel = (
    id: string,
    targetId?: string,
    zone: DropZone = "right",
  ) => {
    setFloating((prev) => prev.filter((f) => f.id !== id));
    setRoot((prev) => {
      if (!prev) return { type: "panel", id };
      if (targetId && zone !== "center") {
        return insertRelative(prev, targetId, id, zone);
      }
      return {
        type: "split",
        id: uid(),
        direction: "row",
        ratio: 0.65,
        a: prev,
        b: { type: "panel", id },
      };
    });
  };

  const handleDropOnPanel = (targetId: string, zone: DropZone) => {
    const dragId = draggingId;
    setDraggingId(null);
    setDropTarget(null);
    if (!dragId || dragId === targetId) return;

    const wasFloating = floating.some((f) => f.id === dragId);
    if (wasFloating) {
      dockFloatingPanel(dragId, targetId, zone === "center" ? "right" : zone);
      return;
    }

    setRoot((prev) => {
      if (!prev) return { type: "panel", id: dragId };
      if (zone === "center") {
        return swapPanels(prev, dragId, targetId);
      }
      const withoutDragged = removePanel(prev, dragId);
      if (!withoutDragged) return { type: "panel", id: dragId };
      return insertRelative(withoutDragged, targetId, dragId, zone);
    });
  };

  const startSplitResize = useCallback(
    (
      splitId: string,
      direction: "row" | "column",
      e: React.PointerEvent<HTMLDivElement>,
    ) => {
      e.preventDefault();
      const splitEl = e.currentTarget.parentElement;
      if (!splitEl) return;
      const rect = splitEl.getBoundingClientRect();
      document.body.style.cursor =
        direction === "row" ? "col-resize" : "row-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: PointerEvent) => {
        const nextRatio =
          direction === "row"
            ? (ev.clientX - rect.left) / rect.width
            : (ev.clientY - rect.top) / rect.height;
        setRoot((prev) => updateSplitRatio(prev, splitId, nextRatio));
      };
      const onUp = () => {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [],
  );

  const computeDropZone = (
    e: React.DragEvent<HTMLElement>,
  ): DropZone => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0.25) return "left";
    if (x > 0.75) return "right";
    if (y < 0.25) return "top";
    if (y > 0.75) return "bottom";
    return "center";
  };

  const bringToFront = (id: string) => {
    const nextZ = ++zCounter.current;
    setFloating((prev) =>
      prev.map((f) => (f.id === id ? { ...f, z: nextZ } : f)),
    );
  };

  const startFloatDrag = (id: string, e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button, input, select")) return;
    e.preventDefault();
    bringToFront(id);
    const win = floating.find((f) => f.id === id);
    if (!win) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = win.x;
    const origY = win.y;
    document.body.style.userSelect = "none";

    const onMove = (ev: PointerEvent) => {
      const nextX = Math.max(
        8,
        Math.min(window.innerWidth - 120, origX + (ev.clientX - startX)),
      );
      const nextY = Math.max(
        56,
        Math.min(window.innerHeight - 60, origY + (ev.clientY - startY)),
      );
      setFloating((prev) =>
        prev.map((f) => (f.id === id ? { ...f, x: nextX, y: nextY } : f)),
      );
    };
    const onUp = () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startFloatResize = (
    id: string,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    bringToFront(id);
    const win = floating.find((f) => f.id === id);
    if (!win) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = win.width;
    const origH = win.height;
    document.body.style.userSelect = "none";

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(280, origW + (ev.clientX - startX));
      const nextH = Math.max(220, origH + (ev.clientY - startY));
      setFloating((prev) =>
        prev.map((f) =>
          f.id === id ? { ...f, width: nextW, height: nextH } : f,
        ),
      );
    };
    const onUp = () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const renderPanel = (id: string, isFloating = false) => {
    const panel = panelMap.get(id);
    if (!panel) return null;
    const isDropHere =
      !isFloating && draggingId && draggingId !== id && dropTarget?.id === id;
    const isMaximized = maximizedId === id;

    return (
      <section
        key={panel.id}
        className={
          "dock-panel " +
          (draggingId === id ? "is-dragging " : "") +
          (isFloating ? "is-floating " : "")
        }
        data-panel-id={panel.id}
        onDragOver={(e) => {
          if (isFloating || !draggingId || draggingId === id) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const zone = computeDropZone(e);
          setDropTarget((cur) =>
            cur?.id === id && cur.zone === zone ? cur : { id, zone },
          );
        }}
        onDragLeave={(e) => {
          if (
            !e.currentTarget.contains(e.relatedTarget as Node | null) &&
            dropTarget?.id === id
          ) {
            setDropTarget(null);
          }
        }}
        onDrop={(e) => {
          if (isFloating || !draggingId || draggingId === id) return;
          e.preventDefault();
          handleDropOnPanel(id, computeDropZone(e));
        }}
      >
        <div
          className="dock-panel-header"
          draggable={!isMobile && !isFloating}
          onDragStart={(e) => {
            if ((e.target as HTMLElement).closest("button, input, select")) {
              e.preventDefault();
              return;
            }
            setDraggingId(id);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", id);
          }}
          onDragEnd={() => {
            setDraggingId(null);
            setDropTarget(null);
          }}
          onPointerDown={
            isFloating ? (e) => startFloatDrag(id, e) : undefined
          }
        >
          <div className="dock-panel-title">
            {!isMobile && (
              <span
                className="dock-drag-handle"
                title={
                  isFloating
                    ? "Drag to move window"
                    : "Drag panel header to dock or swap"
                }
              >
                <GripVertical size={13} />
              </span>
            )}
            {panel.icon}
            <h2>{panel.title}</h2>
          </div>
          <div className="dock-panel-controls">
            {panel.headerExtra}
            {!isMobile && (
              <div className="dock-window-buttons">
                {isFloating ? (
                  <button
                    type="button"
                    className="dock-ctrl-btn"
                    title="Dock panel back into workspace"
                    aria-label={`Dock ${panel.title}`}
                    onClick={() => dockFloatingPanel(id)}
                  >
                    <Pin size={13} />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="dock-ctrl-btn"
                      title="Float panel"
                      aria-label={`Float ${panel.title}`}
                      onClick={() => floatPanel(id)}
                    >
                      <ArrowUpRight size={13} />
                    </button>
                    <button
                      type="button"
                      className="dock-ctrl-btn"
                      title={isMaximized ? "Restore layout" : "Maximize panel"}
                      aria-label={
                        isMaximized
                          ? `Restore ${panel.title}`
                          : `Maximize ${panel.title}`
                      }
                      onClick={() =>
                        setMaximizedId(isMaximized ? null : id)
                      }
                    >
                      {isMaximized ? (
                        <Minimize2 size={13} />
                      ) : (
                        <Maximize2 size={13} />
                      )}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="dock-ctrl-btn"
                  title="Hide panel"
                  aria-label={`Hide ${panel.title}`}
                  onClick={() => hidePanel(id)}
                >
                  <X size={13} />
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="dock-panel-body">{panel.content}</div>
        {isDropHere && dropTarget && (
          <div className={`dock-drop-overlay zone-${dropTarget.zone}`}>
            <span>
              {dropTarget.zone === "center"
                ? "Swap panels"
                : `Dock ${dropTarget.zone}`}
            </span>
          </div>
        )}
      </section>
    );
  };

  const renderNode = (node: LayoutNode): ReactNode => {
    if (node.type === "panel") {
      return (
        <div className="dock-leaf" key={node.id}>
          {renderPanel(node.id, false)}
        </div>
      );
    }
    const isRow = node.direction === "row";
    return (
      <div
        key={node.id}
        className={`dock-split dock-split-${node.direction}`}
      >
        <div
          className="dock-pane"
          style={{
            flexBasis: `calc(${(node.ratio * 100).toFixed(2)}% - 4px)`,
          }}
        >
          {renderNode(node.a)}
        </div>
        <div
          role="separator"
          aria-orientation={isRow ? "vertical" : "horizontal"}
          aria-label="Resize panels"
          title="Drag to resize · double-click to equalize"
          className={`dock-splitter dock-splitter-${node.direction}`}
          onPointerDown={(e) => startSplitResize(node.id, node.direction, e)}
          onDoubleClick={() =>
            setRoot((prev) => updateSplitRatio(prev, node.id, 0.5))
          }
        />
        <div
          className="dock-pane"
          style={{
            flexBasis: `calc(${((1 - node.ratio) * 100).toFixed(2)}% - 4px)`,
          }}
        >
          {renderNode(node.b)}
        </div>
      </div>
    );
  };

  if (isMobile) {
    return (
      <div className="dock-mobile-stack">
        {hidden.length > 0 && (
          <div className="dock-presets">
            {hidden.map((id) => {
              const p = panelMap.get(id);
              if (!p) return null;
              return (
                <button
                  key={id}
                  type="button"
                  className="dock-preset-btn"
                  onClick={() => showPanel(id)}
                >
                  <Plus size={12} />
                  {p.title}
                </button>
              );
            })}
          </div>
        )}
        {panels
          .filter((p) => !hidden.includes(p.id))
          .map((p) => (
            <div className="dock-mobile-item" key={p.id}>
              {renderPanel(p.id, false)}
            </div>
          ))}
      </div>
    );
  }

  return (
    <div className="dock-shell">
      <div className="dock-toolbar">
        <span className="dock-hint">
          Drag panel headers to rearrange or dock · drag dividers to resize
        </span>
        <div className="dock-presets">
          {hidden.map((id) => {
            const p = panelMap.get(id);
            if (!p) return null;
            return (
              <button
                key={id}
                type="button"
                className="dock-preset-btn"
                title={`Show ${p.title} panel`}
                onClick={() => showPanel(id)}
              >
                <Plus size={12} />
                {p.title}
              </button>
            );
          })}
          {floating.map((f) => {
            const p = panelMap.get(f.id);
            if (!p) return null;
            return (
              <button
                key={f.id}
                type="button"
                className="dock-preset-btn floating-pill"
                title={`Dock ${p.title} back into workspace`}
                onClick={() => dockFloatingPanel(f.id)}
              >
                <Pin size={12} />
                Dock {p.title}
              </button>
            );
          })}
          {(
            presets || [
              {
                label: "Default",
                title: "Default layout",
                icon: <PanelBottom size={13} />,
                layout: defaultLayout,
              },
              {
                label: "Columns",
                title: "Three-column layout",
                icon: <Columns3 size={13} />,
                layout: createColumnsLayout,
              },
              {
                label: "Stacked",
                title: "Stacked layout",
                icon: <Rows3 size={13} />,
                layout: createStackedLayout,
              },
            ]
          ).map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="dock-preset-btn"
              title={preset.title}
              onClick={() => applyPreset(preset.layout())}
            >
              {preset.icon}
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className="dock-preset-btn"
            title="Reset layout"
            onClick={() => applyPreset(defaultLayout())}
          >
            <RotateCcw size={12} />
            Reset
          </button>
        </div>
      </div>

      <div className="dock-stage">
        {maximizedId && panelMap.has(maximizedId) ? (
          <div className="dock-leaf">{renderPanel(maximizedId, false)}</div>
        ) : root ? (
          renderNode(root)
        ) : (
          <div className="dock-empty-stage">
            <p className="muted">All panels are floating.</p>
            <button
              type="button"
              className="secondary small"
              onClick={() => applyPreset(defaultLayout())}
            >
              Dock all panels
            </button>
          </div>
        )}
      </div>

      {floating.map((win) => (
        <div
          key={win.id}
          className="dock-floating-window"
          style={{
            left: win.x,
            top: win.y,
            width: win.width,
            height: win.height,
            zIndex: win.z,
          }}
          onPointerDown={() => bringToFront(win.id)}
        >
          {renderPanel(win.id, true)}
          <div
            className="dock-float-resize"
            title="Drag to resize window"
            onPointerDown={(e) => startFloatResize(win.id, e)}
          />
        </div>
      ))}
    </div>
  );
}
