import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/typescript/register";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/css/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/shell/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
(self as any).MonacoEnvironment = { getWorker: () => new EditorWorker() };
const language = (path: string) =>
  path.endsWith(".ts") || path.endsWith(".tsx") || path.endsWith(".js") || path.endsWith(".jsx")
    ? "typescript"
    : path.endsWith(".css")
      ? "css"
      : path.endsWith(".md")
        ? "markdown"
        : path.endsWith(".sh") || path.endsWith(".bash")
          ? "shell"
          : "plaintext";
export interface DiffHandle {
  nextChange: () => void;
  prevChange: () => void;
}
export function Code({
  value,
  onChange,
  path = "",
  readOnly = false,
  height = "360px",
}: {
  value: string;
  onChange?: (s: string) => void;
  path?: string;
  readOnly?: boolean;
  height?: string;
}) {
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null),
    callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    if (!host.current) return;
    const model = monaco.editor.createModel(value, language(path));
    const e = monaco.editor.create(host.current, {
      model,
      theme: "vs-dark",
      readOnly,
      minimap: { enabled: false },
      fontSize: 12,
      scrollBeyondLastLine: false,
      automaticLayout: true,
      wordWrap: "on",
      padding: { top: 14 },
    });
    editor.current = e;
    const subscription = e.onDidChangeModelContent(() =>
      callback.current?.(e.getValue()),
    );
    return () => {
      subscription.dispose();
      e.dispose();
      model.dispose();
      editor.current = null;
    };
  }, [path, readOnly]);
  useEffect(() => {
    if (editor.current && editor.current.getValue() !== value)
      editor.current.setValue(value);
  }, [value]);
  return (
    <div
      ref={host}
      style={{ height, width: "100%", minWidth: 0 }}
      aria-label={readOnly ? "Read-only code" : "Code editor"}
    />
  );
}
export const Diff = forwardRef<
  DiffHandle,
  {
    before: string;
    after: string;
    path: string;
    height?: string | number;
    onChangesUpdate?: (info: { count: number; current: number }) => void;
  }
>(function Diff({ before, after, path, height = 370, onChangesUpdate }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const changesRef = useRef<monaco.editor.ILineChange[]>([]);
  const indexRef = useRef(-1);
  const onUpdateRef = useRef(onChangesUpdate);
  onUpdateRef.current = onChangesUpdate;

  const navigate = (delta: 1 | -1) => {
    const editor = editorRef.current;
    const changes = changesRef.current;
    if (!editor || !changes.length) return;
    const nextIndex =
      indexRef.current < 0
        ? delta > 0
          ? 0
          : changes.length - 1
        : (indexRef.current + delta + changes.length) % changes.length;
    indexRef.current = nextIndex;
    onUpdateRef.current?.({ count: changes.length, current: nextIndex + 1 });
    const ch = changes[nextIndex];
    if (ch.modifiedStartLineNumber > 0) {
      const mod = editor.getModifiedEditor();
      mod.revealLineInCenter(ch.modifiedStartLineNumber);
      mod.setPosition({ lineNumber: ch.modifiedStartLineNumber, column: 1 });
      mod.focus();
    } else {
      const orig = editor.getOriginalEditor();
      const origLine = Math.max(1, ch.originalStartLineNumber);
      orig.revealLineInCenter(origLine);
      orig.setPosition({ lineNumber: origLine, column: 1 });
      if (ch.modifiedEndLineNumber > 0) {
        editor.getModifiedEditor().revealLineInCenter(ch.modifiedEndLineNumber);
      }
    }
  };

  useImperativeHandle(ref, () => ({
    nextChange: () => navigate(1),
    prevChange: () => navigate(-1),
  }));

  useEffect(() => {
    if (!host.current) return;
    indexRef.current = -1;
    changesRef.current = [];
    onUpdateRef.current?.({ count: 0, current: 0 });
    const original = monaco.editor.createModel(before, language(path)),
      modified = monaco.editor.createModel(after, language(path));
    const e = monaco.editor.createDiffEditor(host.current, {
      theme: "vs-dark",
      readOnly: true,
      originalEditable: false,
      minimap: { enabled: false },
      fontSize: 12,
      automaticLayout: true,
      renderSideBySide: true,
      scrollBeyondLastLine: false,
    });
    editorRef.current = e;
    const diffSub = e.onDidUpdateDiff(() => {
      const changes = e.getLineChanges() || [];
      changesRef.current = changes;
      if (indexRef.current >= changes.length) indexRef.current = -1;
      onUpdateRef.current?.({
        count: changes.length,
        current: indexRef.current >= 0 ? indexRef.current + 1 : 0,
      });
    });
    e.setModel({ original, modified });
    return () => {
      diffSub.dispose();
      e.setModel(null);
      e.dispose();
      original.dispose();
      modified.dispose();
      editorRef.current = null;
      changesRef.current = [];
    };
  }, [before, after, path]);
  return (
    <div
      ref={host}
      style={{ height, width: "100%", minWidth: 0 }}
      aria-label={"Diff for " + path}
    />
  );
});
