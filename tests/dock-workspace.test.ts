import { describe, it, expect } from 'vitest';
import {
  createDefaultHistoryLayout,
  updateSplitRatio,
  clampFloatingWindow,
  dockPanelAtEdge,
  swapPanels,
  removePanel,
  type FloatingWindow,
  type LayoutNode,
} from '../src/DockWorkspace';

describe('DockWorkspace layout helpers', () => {
  it('clamps split ratios between 0.15 and 0.85', () => {
    const layout = createDefaultHistoryLayout();
    const low = updateSplitRatio(layout, 'root-col', 0.01);
    expect(low?.type === 'split' && low.ratio).toBe(0.15);

    const high = updateSplitRatio(layout, 'root-col', 0.99);
    expect(high?.type === 'split' && high.ratio).toBe(0.85);

    const equalized = updateSplitRatio(layout, 'top-row', 0.5);
    expect(equalized?.type === 'split' && equalized.a.type === 'split' && equalized.a.ratio).toBe(
      0.5
    );
  });

  it('clamps floating windows inside viewport bounds on shrink', () => {
    const win: FloatingWindow = {
      id: 'diff',
      x: 1500,
      y: 900,
      width: 900,
      height: 700,
      z: 61,
    };
    const clamped = clampFloatingWindow(win, 800, 600);
    expect(clamped.width).toBe(784);
    expect(clamped.height).toBe(584);
    expect(clamped.x).toBe(680);
    expect(clamped.y).toBe(560);

    const offLeft = clampFloatingWindow(
      { ...win, x: -999, y: -50, width: 320, height: 240 },
      800,
      600
    );
    expect(offLeft.x).toBe(-200); // 120 - 320, keeping 120px reachable
    expect(offLeft.y).toBe(0);
  });

  it('docks a panel at left, right, top, or bottom edge without losing siblings', () => {
    const layout = createDefaultHistoryLayout();
    const dockedLeft = dockPanelAtEdge(layout, 'diff', 'left');
    expect(dockedLeft.type).toBe('split');
    if (dockedLeft.type === 'split') {
      expect(dockedLeft.direction).toBe('row');
      expect(dockedLeft.a).toEqual({ type: 'panel', id: 'diff' });
    }

    const dockedBottom = dockPanelAtEdge(layout, 'graph', 'bottom');
    expect(dockedBottom.type).toBe('split');
    if (dockedBottom.type === 'split') {
      expect(dockedBottom.direction).toBe('column');
      expect(dockedBottom.b).toEqual({ type: 'panel', id: 'graph' });
    }
  });

  it('swaps and removes panels cleanly', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 's1',
      direction: 'row',
      ratio: 0.5,
      a: { type: 'panel', id: 'graph' },
      b: { type: 'panel', id: 'diff' },
    };
    const swapped = swapPanels(layout, 'graph', 'diff');
    expect(swapped.type === 'split' && swapped.a).toEqual({ type: 'panel', id: 'diff' });
    expect(swapped.type === 'split' && swapped.b).toEqual({ type: 'panel', id: 'graph' });

    const remaining = removePanel(layout, 'graph');
    expect(remaining).toEqual({ type: 'panel', id: 'diff' });
  });
});
