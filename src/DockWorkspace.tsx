import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import {
  GripVertical,
  Maximize2,
  Minimize2,
  MoreVertical,
  PanelBottom,
  Columns3,
  Rows3,
  RotateCcw,
  ArrowUpRight,
  Pin,
  X,
  Plus,
} from 'lucide-react';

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
  | { type: 'panel'; id: string }
  | {
      type: 'split';
      id: string;
      direction: 'row' | 'column';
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

type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center';
type DockEdge = Exclude<DropZone, 'center'>;

interface PersistedLayout {
  root: LayoutNode | null;
  floating: FloatingWindow[];
  hidden?: string[];
}

const MIN_SPLIT_RATIO = 0.15;
const MAX_SPLIT_RATIO = 0.85;
const KEY_RESIZE_STEP = 0.025;
const KEY_RESIZE_STEP_LARGE = 0.1;
const DRAG_DEADZONE_PX = 6;
const MIN_FLOAT_W = 260;
const MIN_FLOAT_H = 160;

function uid() {
  return 's_' + Math.random().toString(36).slice(2, 9);
}

export function createDefaultHistoryLayout(): LayoutNode {
  return {
    type: 'split',
    id: 'root-col',
    direction: 'column',
    ratio: 0.56,
    a: {
      type: 'split',
      id: 'top-row',
      direction: 'row',
      ratio: 0.68,
      a: { type: 'panel', id: 'graph' },
      b: { type: 'panel', id: 'inspector' },
    },
    b: { type: 'panel', id: 'diff' },
  };
}

function createColumnsLayout(): LayoutNode {
  return {
    type: 'split',
    id: 'cols-outer',
    direction: 'row',
    ratio: 0.4,
    a: { type: 'panel', id: 'graph' },
    b: {
      type: 'split',
      id: 'cols-inner',
      direction: 'row',
      ratio: 0.38,
      a: { type: 'panel', id: 'inspector' },
      b: { type: 'panel', id: 'diff' },
    },
  };
}

function createStackedLayout(): LayoutNode {
  return {
    type: 'split',
    id: 'stack-outer',
    direction: 'column',
    ratio: 0.4,
    a: { type: 'panel', id: 'graph' },
    b: {
      type: 'split',
      id: 'stack-inner',
      direction: 'column',
      ratio: 0.42,
      a: { type: 'panel', id: 'inspector' },
      b: { type: 'panel', id: 'diff' },
    },
  };
}

function collectIds(node: LayoutNode | null, out = new Set<string>()): Set<string> {
  if (!node) return out;
  if (node.type === 'panel') {
    out.add(node.id);
  } else {
    collectIds(node.a, out);
    collectIds(node.b, out);
  }
  return out;
}

export function removePanel(node: LayoutNode | null, id: string): LayoutNode | null {
  if (!node) return null;
  if (node.type === 'panel') return node.id === id ? null : node;
  const a = removePanel(node.a, id);
  const b = removePanel(node.b, id);
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  if (a === node.a && b === node.b) return node;
  return { ...node, a, b };
}

export function swapPanels(node: LayoutNode, idA: string, idB: string): LayoutNode {
  if (node.type === 'panel') {
    if (node.id === idA) return { type: 'panel', id: idB };
    if (node.id === idB) return { type: 'panel', id: idA };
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
  zone: DockEdge
): LayoutNode {
  if (node.type === 'panel') {
    if (node.id !== targetId) return node;
    const direction = zone === 'left' || zone === 'right' ? 'row' : 'column';
    const inserted: LayoutNode = { type: 'panel', id: insertId };
    const before = zone === 'left' || zone === 'top';
    return {
      type: 'split',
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

export function dockPanelAtEdge(root: LayoutNode | null, id: string, edge: DockEdge): LayoutNode {
  const rest = removePanel(root, id);
  if (!rest) return { type: 'panel', id };
  const direction: 'row' | 'column' = edge === 'left' || edge === 'right' ? 'row' : 'column';
  const before = edge === 'left' || edge === 'top';
  return {
    type: 'split',
    id: uid(),
    direction,
    ratio: before ? 0.35 : 0.65,
    a: before ? { type: 'panel', id } : rest,
    b: before ? rest : { type: 'panel', id },
  };
}

export function updateSplitRatio(
  node: LayoutNode | null,
  splitId: string,
  ratio: number
): LayoutNode | null {
  if (!node) return null;
  if (node.type === 'panel') return node;
  if (node.id === splitId) {
    return { ...node, ratio: Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio)) };
  }
  const a = updateSplitRatio(node.a, splitId, ratio);
  const b = updateSplitRatio(node.b, splitId, ratio);
  if (a === node.a && b === node.b) return node;
  return { ...node, a: a!, b: b! };
}

export function clampFloatingWindow(win: FloatingWindow, vw: number, vh: number): FloatingWindow {
  const safeVw = Math.max(MIN_FLOAT_W + 16, vw);
  const safeVh = Math.max(MIN_FLOAT_H + 16, vh);
  const width = Math.min(Math.max(win.width, MIN_FLOAT_W), safeVw - 16);
  const height = Math.min(Math.max(win.height, MIN_FLOAT_H), safeVh - 16);
  const minX = 120 - width;
  const maxX = Math.max(minX, vw - 120);
  const x = Math.min(Math.max(win.x, minX), maxX);
  const maxY = Math.max(0, vh - 40);
  const y = Math.min(Math.max(win.y, 0), maxY);
  return { ...win, x, y, width, height };
}

function loadPersistedLayout(storageKey: string, expectedIds: string[]): PersistedLayout | null {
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
    if (present.size !== expectedIds.length || expectedIds.some((id) => !present.has(id))) {
      return null;
    }
    return { root: parsed.root, floating, hidden };
  } catch {
    return null;
  }
}

function trySetPointerCapture(el: HTMLElement, pointerId: number) {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Synthetic or unsupported pointer events
  }
}

function tryReleasePointerCapture(el: HTMLElement, pointerId: number) {
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Already released or unsupported
  }
}

export function DockWorkspace({
  panels,
  storageKey = 'gitscope-history-dock-v2',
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
  const defaultHiddenIds = panels.filter((p) => p.defaultHidden).map((p) => p.id);

  const [root, setRoot] = useState<LayoutNode | null>(() => {
    const saved = loadPersistedLayout(storageKey, expectedIds);
    return saved ? saved.root : defaultLayout();
  });
  const [floating, setFloating] = useState<FloatingWindow[]>(() => {
    const saved = loadPersistedLayout(storageKey, expectedIds);
    if (!saved) return [];
    if (typeof window === 'undefined') return saved.floating;
    return saved.floating.map((w) => clampFloatingWindow(w, window.innerWidth, window.innerHeight));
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
  const [openMenu, setOpenMenu] = useState<{
    panelId: string;
    left: number;
    top: number;
  } | null>(null);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 768
  );

  const zCounter = useRef(60);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const panelElsRef = useRef(new Map<string, HTMLElement>());
  const menuTriggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        setIsMobile(vw <= 768);
        setOpenMenu(null);
        setFloating((prev) => {
          if (prev.length === 0) return prev;
          let changed = false;
          const next = prev.map((win) => {
            const clamped = clampFloatingWindow(win, vw, vh);
            if (
              clamped.x !== win.x ||
              clamped.y !== win.y ||
              clamped.width !== win.width ||
              clamped.height !== win.height
            ) {
              changed = true;
              return clamped;
            }
            return win;
          });
          return changed ? next : prev;
        });
      });
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ root, floating, hidden }));
    } catch {
      // Ignore storage quota errors
    }
  }, [root, floating, hidden, storageKey]);

  const closePanelMenu = useCallback(
    (restoreFocus = false) => {
      const ownerId = openMenu?.panelId;
      setOpenMenu(null);
      if (restoreFocus && ownerId) {
        requestAnimationFrame(() => {
          const trigger = menuTriggerRefs.current.get(ownerId);
          if (trigger?.isConnected) trigger.focus();
        });
      }
    },
    [openMenu]
  );

  useEffect(() => {
    if (!openMenu) return;
    const menuEl = menuRef.current;
    if (menuEl) {
      const trigger = menuTriggerRefs.current.get(openMenu.panelId);
      if (trigger) {
        const r = trigger.getBoundingClientRect();
        const mw = menuEl.offsetWidth || 196;
        const mh = menuEl.offsetHeight || 220;
        const left = Math.min(Math.max(8, r.right - mw), Math.max(8, window.innerWidth - mw - 8));
        const below = r.bottom + 4;
        const top = below + mh > window.innerHeight - 8 ? Math.max(8, r.top - mh - 4) : below;
        menuEl.style.left = `${Math.round(left)}px`;
        menuEl.style.top = `${Math.round(top)}px`;
      }
      menuEl.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')?.focus();
    }

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      const trigger = menuTriggerRefs.current.get(openMenu.panelId);
      if (menuRef.current?.contains(target) || trigger?.contains(target)) return;
      setOpenMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [openMenu]);

  useEffect(() => {
    if (!maximizedId || openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('dialog, [role="dialog"], [role="menu"], input, textarea, select')) {
        return;
      }
      setMaximizedId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maximizedId, openMenu]);

  const applyPreset = (nextRoot: LayoutNode) => {
    setOpenMenu(null);
    setRoot(nextRoot);
    setFloating([]);
    setHidden(defaultHiddenIds);
    setMaximizedId(null);
  };

  const hidePanel = (id: string) => {
    const panelEl = panelElsRef.current.get(id);
    const active = document.activeElement;
    const hadFocus =
      Boolean(panelEl && active && panelEl.contains(active)) || openMenu?.panelId === id;
    setOpenMenu((cur) => (cur?.panelId === id ? null : cur));
    setRoot((prev) => removePanel(prev, id));
    setFloating((prev) => prev.filter((f) => f.id !== id));
    setHidden((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setMaximizedId((cur) => (cur === id ? null : cur));
    if (hadFocus) {
      requestAnimationFrame(() => {
        const restoreBtn = toolbarRef.current?.querySelector<HTMLButtonElement>(
          `[data-restore-panel="${id}"]`
        );
        if (restoreBtn) {
          restoreBtn.focus();
          return;
        }
        toolbarRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      });
    }
  };

  const showPanel = (id: string) => {
    setHidden((prev) => prev.filter((h) => h !== id));
    setRoot((prev) => {
      if (!prev) return { type: 'panel', id };
      return {
        type: 'split',
        id: uid(),
        direction: 'column',
        ratio: 0.24,
        a: { type: 'panel', id },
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
    const clamped = clampFloatingWindow(
      { id, x, y, width, height, z: ++zCounter.current },
      window.innerWidth,
      window.innerHeight
    );
    setFloating((prev) => [...prev, clamped]);
  };

  const dockFloatingPanel = (id: string, targetId?: string, zone: DropZone = 'right') => {
    setFloating((prev) => prev.filter((f) => f.id !== id));
    setMaximizedId(null);
    setRoot((prev) => {
      if (!prev) return { type: 'panel', id };
      if (targetId && zone !== 'center') {
        return insertRelative(prev, targetId, id, zone);
      }
      return {
        type: 'split',
        id: uid(),
        direction: 'row',
        ratio: 0.65,
        a: prev,
        b: { type: 'panel', id },
      };
    });
  };

  const dockAtEdge = (id: string, edge: DockEdge) => {
    setFloating((prev) => prev.filter((f) => f.id !== id));
    setMaximizedId(null);
    setRoot((prev) => dockPanelAtEdge(prev, id, edge));
  };

  const swapDockedPanels = (idA: string, idB: string) => {
    setMaximizedId(null);
    setRoot((prev) => (prev ? swapPanels(prev, idA, idB) : prev));
  };

  const handleDropOnPanel = (targetId: string, zone: DropZone) => {
    const dragId = draggingId;
    setDraggingId(null);
    setDropTarget(null);
    if (!dragId || dragId === targetId) return;

    const wasFloating = floating.some((f) => f.id === dragId);
    if (wasFloating) {
      dockFloatingPanel(dragId, targetId, zone === 'center' ? 'right' : zone);
      return;
    }

    setRoot((prev) => {
      if (!prev) return { type: 'panel', id: dragId };
      if (zone === 'center') {
        return swapPanels(prev, dragId, targetId);
      }
      const withoutDragged = removePanel(prev, dragId);
      if (!withoutDragged) return { type: 'panel', id: dragId };
      return insertRelative(withoutDragged, targetId, dragId, zone);
    });
  };

  const startSplitResize = useCallback(
    (splitId: string, direction: 'row' | 'column', e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const splitter = e.currentTarget;
      const splitEl = splitter.parentElement;
      if (!splitEl) return;
      const rect = splitEl.getBoundingClientRect();
      const pointerId = e.pointerId;
      trySetPointerCapture(splitter, pointerId);
      splitter.classList.add('is-active');
      document.body.classList.add('is-resizing');
      document.body.style.cursor = direction === 'row' ? 'col-resize' : 'row-resize';

      const onMove = (ev: PointerEvent) => {
        const nextRatio =
          direction === 'row'
            ? (ev.clientX - rect.left) / rect.width
            : (ev.clientY - rect.top) / rect.height;
        setRoot((prev) => updateSplitRatio(prev, splitId, nextRatio));
      };
      const onEnd = () => {
        splitter.removeEventListener('pointermove', onMove);
        splitter.removeEventListener('pointerup', onEnd);
        splitter.removeEventListener('pointercancel', onEnd);
        tryReleasePointerCapture(splitter, pointerId);
        splitter.classList.remove('is-active');
        document.body.classList.remove('is-resizing');
        document.body.style.cursor = '';
      };
      splitter.addEventListener('pointermove', onMove);
      splitter.addEventListener('pointerup', onEnd);
      splitter.addEventListener('pointercancel', onEnd);
    },
    []
  );

  const handleSplitKeyDown = useCallback(
    (
      splitId: string,
      direction: 'row' | 'column',
      ratio: number,
      e: React.KeyboardEvent<HTMLDivElement>
    ) => {
      const isRow = direction === 'row';
      const shrinkKey = isRow ? 'ArrowLeft' : 'ArrowUp';
      const growKey = isRow ? 'ArrowRight' : 'ArrowDown';
      const step = e.shiftKey ? KEY_RESIZE_STEP_LARGE : KEY_RESIZE_STEP;

      if (e.key === shrinkKey) {
        e.preventDefault();
        setRoot((prev) => updateSplitRatio(prev, splitId, ratio - step));
      } else if (e.key === growKey) {
        e.preventDefault();
        setRoot((prev) => updateSplitRatio(prev, splitId, ratio + step));
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        setRoot((prev) => updateSplitRatio(prev, splitId, 0.5));
      }
    },
    []
  );

  const computeDropZone = (e: React.DragEvent<HTMLElement>): DropZone => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0.25) return 'left';
    if (x > 0.75) return 'right';
    if (y < 0.25) return 'top';
    if (y > 0.75) return 'bottom';
    return 'center';
  };

  const bringToFront = (id: string) => {
    const nextZ = ++zCounter.current;
    setFloating((prev) => prev.map((f) => (f.id === id ? { ...f, z: nextZ } : f)));
  };

  const startFloatDrag = (id: string, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, select, textarea, a, [role="menu"]')) {
      return;
    }
    e.preventDefault();
    bringToFront(id);
    const win = floating.find((f) => f.id === id);
    if (!win) return;
    const header = e.currentTarget;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = win.x;
    const origY = win.y;
    let dragging = false;
    trySetPointerCapture(header, pointerId);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging) {
        if (Math.hypot(dx, dy) < DRAG_DEADZONE_PX) return;
        dragging = true;
        setOpenMenu(null);
        document.body.classList.add('is-dragging');
      }
      setFloating((prev) =>
        prev.map((f) =>
          f.id === id
            ? clampFloatingWindow(
                { ...f, x: origX + dx, y: origY + dy },
                window.innerWidth,
                window.innerHeight
              )
            : f
        )
      );
    };
    const onEnd = () => {
      header.removeEventListener('pointermove', onMove);
      header.removeEventListener('pointerup', onEnd);
      header.removeEventListener('pointercancel', onEnd);
      tryReleasePointerCapture(header, pointerId);
      if (dragging) {
        document.body.classList.remove('is-dragging');
      }
    };
    header.addEventListener('pointermove', onMove);
    header.addEventListener('pointerup', onEnd);
    header.addEventListener('pointercancel', onEnd);
  };

  const startFloatResize = (id: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront(id);
    const win = floating.find((f) => f.id === id);
    if (!win) return;
    const grip = e.currentTarget;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = win.width;
    const origH = win.height;
    trySetPointerCapture(grip, pointerId);
    document.body.classList.add('is-resizing');

    const onMove = (ev: PointerEvent) => {
      const nextW = origW + (ev.clientX - startX);
      const nextH = origH + (ev.clientY - startY);
      setFloating((prev) =>
        prev.map((f) =>
          f.id === id
            ? clampFloatingWindow(
                { ...f, width: nextW, height: nextH },
                window.innerWidth,
                window.innerHeight
              )
            : f
        )
      );
    };
    const onEnd = () => {
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onEnd);
      grip.removeEventListener('pointercancel', onEnd);
      tryReleasePointerCapture(grip, pointerId);
      document.body.classList.remove('is-resizing');
    };
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onEnd);
    grip.addEventListener('pointercancel', onEnd);
  };

  const resetFloatSize = (id: string) => {
    const width = Math.min(620, Math.max(360, window.innerWidth * 0.45));
    const height = Math.min(480, Math.max(300, window.innerHeight * 0.5));
    setFloating((prev) =>
      prev.map((f) =>
        f.id === id
          ? clampFloatingWindow({ ...f, width, height }, window.innerWidth, window.innerHeight)
          : f
      )
    );
  };

  const togglePanelMenu = (panelId: string, anchor: HTMLButtonElement) => {
    if (openMenu?.panelId === panelId) {
      closePanelMenu(false);
      return;
    }
    const r = anchor.getBoundingClientRect();
    setOpenMenu({
      panelId,
      left: Math.max(8, r.right - 196),
      top: Math.max(8, r.bottom + 4),
    });
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const menuEl = menuRef.current;
    if (!menuEl) return;
    const items = Array.from(
      menuEl.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      closePanelMenu(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length === 0) return;
      const next =
        e.key === 'ArrowDown'
          ? (index + 1) % items.length
          : (index - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      closePanelMenu(false);
    }
  };

  const renderPanel = (id: string, isFloating = false) => {
    const panel = panelMap.get(id);
    if (!panel) return null;
    const isDropHere = !isFloating && draggingId && draggingId !== id && dropTarget?.id === id;
    const isMaximized = maximizedId === id;
    const isMenuOpen = openMenu?.panelId === id;
    const titleId = `dock-panel-title-${panel.id}`;

    return (
      <section
        key={panel.id}
        ref={(el) => {
          if (el) panelElsRef.current.set(panel.id, el);
          else panelElsRef.current.delete(panel.id);
        }}
        role="region"
        aria-labelledby={titleId}
        className={
          'dock-panel ' +
          (draggingId === id ? 'is-dragging ' : '') +
          (isFloating ? 'is-floating ' : '')
        }
        data-panel-id={panel.id}
        onDragOver={(e) => {
          if (isFloating || !draggingId || draggingId === id) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const zone = computeDropZone(e);
          setDropTarget((cur) => (cur?.id === id && cur.zone === zone ? cur : { id, zone }));
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dropTarget?.id === id) {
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
            if ((e.target as HTMLElement).closest('button, input, select, textarea, a')) {
              e.preventDefault();
              return;
            }
            setOpenMenu(null);
            setDraggingId(id);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', id);
          }}
          onDragEnd={() => {
            setDraggingId(null);
            setDropTarget(null);
          }}
          onPointerDown={isFloating ? (e) => startFloatDrag(id, e) : undefined}
        >
          <div className="dock-panel-title">
            {!isMobile && (
              <span
                className="dock-drag-handle"
                title={isFloating ? 'Drag to move window' : 'Drag panel header to dock or swap'}
              >
                <GripVertical size={13} />
              </span>
            )}
            {panel.icon}
            <h2 id={titleId}>{panel.title}</h2>
          </div>
          <div className="dock-panel-controls">
            {panel.headerExtra}
            {!isMobile && (
              <div className="dock-window-buttons">
                <button
                  ref={(el) => {
                    if (el) menuTriggerRefs.current.set(id, el);
                    else menuTriggerRefs.current.delete(id);
                  }}
                  type="button"
                  className="dock-ctrl-btn"
                  title={`${panel.title} window options`}
                  aria-label={`${panel.title} window options`}
                  aria-haspopup="menu"
                  aria-expanded={isMenuOpen}
                  onClick={(e) => togglePanelMenu(id, e.currentTarget)}
                >
                  <MoreVertical size={13} />
                </button>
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
                      title={isMaximized ? 'Restore layout' : 'Maximize panel'}
                      aria-label={
                        isMaximized ? `Restore ${panel.title}` : `Maximize ${panel.title}`
                      }
                      onClick={() => setMaximizedId(isMaximized ? null : id)}
                    >
                      {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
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
            <span>{dropTarget.zone === 'center' ? 'Swap panels' : `Dock ${dropTarget.zone}`}</span>
          </div>
        )}
      </section>
    );
  };

  const renderNode = (node: LayoutNode): ReactNode => {
    if (node.type === 'panel') {
      return (
        <div className="dock-leaf" key={node.id}>
          {renderPanel(node.id, false)}
        </div>
      );
    }
    const isRow = node.direction === 'row';
    return (
      <div key={node.id} className={`dock-split dock-split-${node.direction}`}>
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
          tabIndex={0}
          aria-orientation={isRow ? 'vertical' : 'horizontal'}
          aria-label={isRow ? 'Resize columns' : 'Resize rows'}
          aria-valuenow={Math.round(node.ratio * 100)}
          aria-valuemin={Math.round(MIN_SPLIT_RATIO * 100)}
          aria-valuemax={Math.round(MAX_SPLIT_RATIO * 100)}
          title="Drag or use arrow keys to resize · double-click or press Home/End to equalize"
          className={`dock-splitter dock-splitter-${node.direction}`}
          onPointerDown={(e) => startSplitResize(node.id, node.direction, e)}
          onKeyDown={(e) => handleSplitKeyDown(node.id, node.direction, node.ratio, e)}
          onDoubleClick={() => setRoot((prev) => updateSplitRatio(prev, node.id, 0.5))}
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

  const renderOptionsMenu = () => {
    if (!openMenu) return null;
    const panel = panelMap.get(openMenu.panelId);
    if (!panel) return null;
    const id = panel.id;
    const isFloating = floating.some((f) => f.id === id);
    const isMaximized = maximizedId === id;
    const dockedIds = Array.from(collectIds(root));
    const swapTargets = !isFloating
      ? dockedIds
          .filter((otherId) => otherId !== id)
          .map((otherId) => panelMap.get(otherId))
          .filter((p): p is DockPanelConfig => Boolean(p))
      : [];

    const runAction = (action: () => void, restoreFocus = true) => {
      closePanelMenu(restoreFocus);
      action();
    };

    return (
      <div
        ref={menuRef}
        role="menu"
        aria-label={`${panel.title} window options`}
        className="dock-panel-menu"
        style={{ left: openMenu.left, top: openMenu.top }}
        onKeyDown={onMenuKeyDown}
      >
        <button
          type="button"
          role="menuitem"
          className="dock-menu-item"
          onClick={() => runAction(() => dockAtEdge(id, 'left'))}
        >
          Dock left
        </button>
        <button
          type="button"
          role="menuitem"
          className="dock-menu-item"
          onClick={() => runAction(() => dockAtEdge(id, 'right'))}
        >
          Dock right
        </button>
        <button
          type="button"
          role="menuitem"
          className="dock-menu-item"
          onClick={() => runAction(() => dockAtEdge(id, 'top'))}
        >
          Dock top
        </button>
        <button
          type="button"
          role="menuitem"
          className="dock-menu-item"
          onClick={() => runAction(() => dockAtEdge(id, 'bottom'))}
        >
          Dock bottom
        </button>
        {swapTargets.length > 0 && (
          <>
            <hr role="separator" className="dock-menu-sep" />
            {swapTargets.map((target) => (
              <button
                key={target.id}
                type="button"
                role="menuitem"
                className="dock-menu-item"
                onClick={() => runAction(() => swapDockedPanels(id, target.id))}
              >
                Swap with {target.title}
              </button>
            ))}
          </>
        )}
        <hr role="separator" className="dock-menu-sep" />
        {isFloating ? (
          <button
            type="button"
            role="menuitem"
            className="dock-menu-item"
            onClick={() => runAction(() => dockFloatingPanel(id))}
          >
            Pin (Re-dock)
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            className="dock-menu-item"
            onClick={() => runAction(() => floatPanel(id))}
          >
            Float
          </button>
        )}
        {!isFloating && (
          <button
            type="button"
            role="menuitem"
            className="dock-menu-item"
            onClick={() => runAction(() => setMaximizedId(isMaximized ? null : id))}
          >
            {isMaximized ? 'Restore' : 'Maximize'}
          </button>
        )}
        <hr role="separator" className="dock-menu-sep" />
        <button
          type="button"
          role="menuitem"
          className="dock-menu-item"
          onClick={() => runAction(() => hidePanel(id), false)}
        >
          Hide
        </button>
      </div>
    );
  };

  if (isMobile) {
    return (
      <div className="dock-mobile-stack">
        {hidden.length > 0 && (
          <div className="dock-presets" ref={toolbarRef}>
            {hidden.map((id) => {
              const p = panelMap.get(id);
              if (!p) return null;
              return (
                <button
                  key={id}
                  type="button"
                  data-restore-panel={id}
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
      <div className="dock-toolbar" ref={toolbarRef}>
        <span className="dock-hint">
          Drag panel headers or use ⋮ menu to rearrange · drag or focus dividers to resize
        </span>
        <div className="dock-presets">
          {hidden.map((id) => {
            const p = panelMap.get(id);
            if (!p) return null;
            return (
              <button
                key={id}
                type="button"
                data-restore-panel={id}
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
                label: 'Default',
                title: 'Default layout',
                icon: <PanelBottom size={13} />,
                layout: defaultLayout,
              },
              {
                label: 'Columns',
                title: 'Three-column layout',
                icon: <Columns3 size={13} />,
                layout: createColumnsLayout,
              },
              {
                label: 'Stacked',
                title: 'Stacked layout',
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
            <p className="muted">All panels are floating or hidden.</p>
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
          onPointerDownCapture={() => bringToFront(win.id)}
        >
          {renderPanel(win.id, true)}
          <div
            className="dock-float-resize"
            title="Drag to resize window · double-click to reset size"
            aria-hidden="true"
            onPointerDown={(e) => startFloatResize(win.id, e)}
            onDoubleClick={() => resetFloatSize(win.id)}
          />
        </div>
      ))}

      {renderOptionsMenu()}
    </div>
  );
}
