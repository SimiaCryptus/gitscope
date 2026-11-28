import { useState } from "react";
import { ArrowUpRight, Check, Copy, TerminalSquare } from "lucide-react";
import {
  buildDiagnosticsReport,
  getLogHistory,
  getLogLevel,
  type LogLevel,
} from "./logger";
import { updateLogLevel } from "./store";
import type { Snapshot } from "./types";

const RUNTIME_LIBRARIES = [
  {
    name: "React & React DOM",
    pkg: "react",
    version: "19.0",
    url: "https://react.dev",
    role: "Component UI framework",
  },
  {
    name: "Zustand",
    pkg: "zustand",
    version: "5.0",
    url: "https://zustand.docs.pmnd.rs",
    role: "Lightweight state management",
  },
  {
    name: "isomorphic-git",
    pkg: "isomorphic-git",
    version: "1.37",
    url: "https://isomorphic-git.org",
    role: "Pure JavaScript Git implementation",
  },
  {
    name: "LightningFS",
    pkg: "@isomorphic-git/lightning-fs",
    version: "4.6",
    url: "https://github.com/isomorphic-git/lightning-fs",
    role: "IndexedDB-backed virtual filesystem",
  },
  {
    name: "Monaco Editor",
    pkg: "monaco-editor",
    version: "0.57",
    url: "https://microsoft.github.io/monaco-editor/",
    role: "Code editor and side-by-side diff viewer",
  },
  {
    name: "D3",
    pkg: "d3",
    version: "7.9",
    url: "https://d3js.org",
    role: "Commit DAG graph layout & rendering",
  },
  {
    name: "jsdiff",
    pkg: "diff",
    version: "8.0",
    url: "https://github.com/kpdecker/jsdiff",
    role: "Line-level diffing & blame attribution",
  },
  {
    name: "node-diff3",
    pkg: "node-diff3",
    version: "3.2",
    url: "https://github.com/bhousel/node-diff3",
    role: "Three-way text merge engine",
  },
  {
    name: "fflate",
    pkg: "fflate",
    version: "0.8",
    url: "https://github.com/101arrowz/fflate",
    role: "Fast ZIP backup import & export",
  },
  {
    name: "Lucide React",
    pkg: "lucide-react",
    version: "0.468",
    url: "https://lucide.dev",
    role: "Open-source icon set",
  },
  {
    name: "buffer",
    pkg: "buffer",
    version: "6.0",
    url: "https://github.com/feross/buffer",
    role: "Node.js Buffer polyfill for browsers",
  },
] as const;

const TOOLCHAIN_LIBRARIES = [
  "Vite 8",
  "vite-plugin-pwa",
  "Tailwind CSS 4",
  "TypeScript 5.9",
  "Vitest",
  "Playwright",
] as const;

export function AboutModal({
  snapshot,
  view,
  onCopySuccess,
}: {
  snapshot: Snapshot | null;
  view: string;
  onCopySuccess?: (msg: string) => void;
}) {
  const [logLevel, setLevel] = useState<LogLevel>(() => getLogLevel());
  const [copied, setCopied] = useState(false);
  const logCount = getLogHistory().length;

  function handleLevelChange(next: LogLevel) {
    setLevel(next);
    updateLogLevel(next);
  }

  function copyDiagnostics() {
    const report = buildDiagnosticsReport({
      view,
      workspace: snapshot
        ? {
            id: snapshot.id,
            name: snapshot.name,
            backend: snapshot.backend,
            branch: snapshot.branch,
            head: snapshot.head,
            commits: snapshot.commits.length,
            files: snapshot.files.length,
            pending: snapshot.pending ? snapshot.pending.kind : null,
            remote: snapshot.remote?.url || null,
          }
        : null,
    });
    navigator.clipboard
      ?.writeText(report)
      .then(() => {
        setCopied(true);
        onCopySuccess?.("Diagnostics copied to clipboard.");
        setTimeout(() => setCopied(false), 3000);
      })
      .catch(() => {
        // Fallback: log report to console if clipboard is unavailable
        console.info("[GitScope:diagnostics]\n" + report);
        onCopySuccess?.("Clipboard unavailable — diagnostics written to console.");
      });
  }

  return (
    <div className="about-modal">
      <span className="eyebrow">ABOUT GITSCOPE</span>
      <h2>GitScope v1.0</h2>
      <p>
        A local-first visual Git workspace running real Git objects in your
        browser, with interactive commit graphs, three-way merge conflict
        resolution, local folder access, and remote cloning.
      </p>

      <section className="about-section">
        <h3>Project &amp; Attribution</h3>
        <dl className="about-links">
          <dt>Current home</dt>
          <dd>
            <a
              href="https://github.com/SimiaCryptus/gitscope"
              target="_blank"
              rel="noreferrer"
            >
              github.com/SimiaCryptus/gitscope <ArrowUpRight size={12} />
            </a>
            {" · "}
            <a
              href="https://gitscope.cognotik.com"
              target="_blank"
              rel="noreferrer"
            >
              gitscope.cognotik.com <ArrowUpRight size={12} />
            </a>
          </dd>
          <dt>Maintainer</dt>
          <dd>SimiaCryptus (Andrew Charneski)</dd>
          <dt>Forked from</dt>
          <dd>
            <a
              href="https://github.com/aadi90392/gitscope"
              target="_blank"
              rel="noreferrer"
            >
              github.com/aadi90392/gitscope <ArrowUpRight size={12} />
            </a>{" "}
            — originally built by <b>Aditya Upadhyay</b>
          </dd>
          <dt>License</dt>
          <dd>MIT License · Copyright © 2026 Aditya Upadhyay &amp; contributors</dd>
        </dl>
      </section>

      <section className="about-section">
        <h3>Open-Source Libraries</h3>
        <ul className="library-list">
          {RUNTIME_LIBRARIES.map((lib) => (
            <li key={lib.pkg}>
              <a href={lib.url} target="_blank" rel="noreferrer">
                <b>{lib.name}</b>
                <code>v{lib.version}</code>
              </a>
              <span>{lib.role}</span>
            </li>
          ))}
        </ul>
        <p className="toolchain-note">
          Built &amp; verified with: {TOOLCHAIN_LIBRARIES.join(" · ")}
        </p>
      </section>

      <section className="about-section about-diagnostics">
        <h3>
          <TerminalSquare size={14} />
          Diagnostics &amp; Console Logging
        </h3>
        <div className="diagnostics-row">
          <label className="diag-level">
            Console log level
            <select
              aria-label="Console log level"
              value={logLevel}
              onChange={(e) => handleLevelChange(e.target.value as LogLevel)}
            >
              <option value="debug">debug (verbose)</option>
              <option value="info">info (default)</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
              <option value="silent">silent</option>
            </select>
          </label>
          <button
            type="button"
            className="secondary"
            onClick={copyDiagnostics}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied
              ? "Copied diagnostics"
              : `Copy diagnostics (${logCount} logs)`}
          </button>
        </div>
        <p className="toolchain-note">
          Tip: append <code>?debug=1</code> or <code>?log=debug</code> to the
          URL to start with verbose logging enabled.
        </p>
      </section>
    </div>
  );
}
