# Commit Diff "Compare Against" Selector — Chrome Memory Corruption / Crash Investigation

## Summary

The **Compare against** `<select>` dropdown in the former **Commit Diff** panel could trigger severe memory corruption, renderer OOM crashes, or UI freezes in Chromium-based browsers (Chrome, Edge, Brave). The selector has been removed and replaced by a dedicated **Compare branches** mode in the History view and a general-purpose **File Viewer** panel.

## Root Causes

1. **Unbounded `<select>` inside a draggable dock header**:
   - The selector rendered an `<option>` element for every loaded commit (`s.commits`, 500+ entries) with full commit messages directly inside a `draggable="true"` `.dock-panel-header`.
   - Opening a native Chromium `<select>` popup with hundreds of long option strings inside a draggable flex container with backdrop/compositing layers has been observed to trigger Blink popup layout/compositor instability and heap corruption.

2. **Arbitrary cross-history full-blob diff hydration**:
   - Selecting an arbitrary distant commit in **Compare against** invoked `engine.detail(selected, compare)`, which diffed two potentially distant trees and eagerly read **every** changed blob in parallel (`Promise.all(diffs.map(...))`).
   - All `before` and `after` file contents were then serialized across the Web Worker boundary via structured clone (`postMessage`), retained in React state, and cached in `Engine.detailCache` (up to 50 entries).
   - Comparing commits separated by hundreds of changes could allocate hundreds of megabytes across both the Worker and main-thread V8 heaps simultaneously, culminating in Monaco DiffEditor model allocation spikes and tab crashes.

3. **Redundant UX**:
   - Comparing a single commit against an arbitrary unrelated commit from a flat 500-item dropdown was rarely useful compared to comparing two branches.

## Mitigation & Fix

- **Removed** the "Compare against" `<select>` from the panel header and eliminated arbitrary commit-to-commit selection from the File Viewer panel.
- **Replaced** the "Commit Diff" panel with a general **File Viewer** panel that toggles between **Diff** (against the commit's first parent, or branch merge-base in branch comparison mode) and **File** (the resulting file content at the commit).
- **Added** a dedicated **Compare branches** mode in the History view to compare two branches cleanly with shared graph, inspector, and file viewer panels.
