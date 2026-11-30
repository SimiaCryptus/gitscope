import { useMemo, useState } from "react";
import {
  Check,
  GitBranch,
  GitFork,
  LoaderCircle,
  Play,
  Sparkles,
  TerminalSquare,
  AlertCircle,
} from "lucide-react";
import { rpc } from "./store";
import type { CommandActionResult, Snapshot } from "./types";

export type ScopeActionTab = "untangle" | "rebase" | "mcs";
export type McsActionKind = "derive" | "verify" | "split" | "rm";
export type McsScopeKind = "commit" | "range" | "recent" | "all";

export type ScopeActionPreset = {
  tab: ScopeActionTab;
  target?: string;
  base?: string;
  onto?: string;
  branch?: string;
  mcsAction?: McsActionKind;
  mcsScope?: McsScopeKind;
};

type Props = {
  snapshot: Snapshot;
  selectedCommit?: string;
  preset: ScopeActionPreset;
  onSuccess: (snapshot: Snapshot, toast: string) => void;
  onClose: () => void;
};

export function ScopeActionsModal({
  snapshot,
  selectedCommit,
  preset,
  onSuccess,
  onClose,
}: Props) {
  const defaultTarget = preset.target || selectedCommit || snapshot.head || "HEAD";
  const otherBranch =
    snapshot.branches.find((b) => b.name !== snapshot.branch)?.name ||
    snapshot.branches[0]?.name ||
    "";

  const [tab, setTab] = useState<ScopeActionTab>(preset.tab);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [output, setOutput] = useState("");
  const [lastSuccessLabel, setLastSuccessLabel] = useState("");

  // Untangle form state
  const [untangleTarget, setUntangleTarget] = useState(
    preset.tab === "untangle" ? defaultTarget : selectedCommit || snapshot.branch || "HEAD",
  );
  const [untangleBase, setUntangleBase] = useState(preset.base || "");
  const [untangleBranch, setUntangleBranch] = useState("");
  const [untangleEmitBranch, setUntangleEmitBranch] = useState(true);
  const [untangleReplace, setUntangleReplace] = useState(false);
  const [untanglePerCommit, setUntanglePerCommit] = useState(false);
  const [untangleNoLlm, setUntangleNoLlm] = useState(false);
  const [untangleDryRun, setUntangleDryRun] = useState(false);

  // Rebase form state
  const [rebaseBranch, setRebaseBranch] = useState(
    preset.branch || snapshot.branch || "",
  );
  const [rebaseOnto, setRebaseOnto] = useState(preset.onto || otherBranch);
  const [rebaseAutostash, setRebaseAutostash] = useState(true);

  // MCS form state
  const [mcsAction, setMcsAction] = useState<McsActionKind>(
    preset.mcsAction || "derive",
  );
  const [mcsScope, setMcsScope] = useState<McsScopeKind>(
    preset.mcsScope || (preset.base ? "range" : "commit"),
  );
  const [mcsTarget, setMcsTarget] = useState(
    preset.tab === "mcs" ? defaultTarget : selectedCommit || snapshot.head || "HEAD",
  );
  const [mcsBase, setMcsBase] = useState(preset.base || "");
  const [mcsMaxCount, setMcsMaxCount] = useState("5");
  const [mcsNoLlm, setMcsNoLlm] = useState(false);
  const [mcsForce, setMcsForce] = useState(false);
  const [mcsPrune, setMcsPrune] = useState(false);
  const [mcsMetric, setMcsMetric] = useState<"bytes" | "lines">("bytes");

  const previewCommand = useMemo(() => {
    if (tab === "untangle") {
      const parts = ["git", "untangle"];
      const emit: string[] = [];
      if (untangleEmitBranch) emit.push("branch");
      if (untangleReplace) emit.push("replace");
      if (emit.length === 0) emit.push(untangleDryRun ? "none" : "branch");
      parts.push("--emit", emit.join(","));
      if (untangleBase.trim()) parts.push("--base", untangleBase.trim());
      if (untangleBranch.trim()) parts.push("--branch", untangleBranch.trim());
      if (untanglePerCommit) parts.push("--per-commit");
      if (untangleNoLlm) parts.push("--no-llm");
      if (untangleDryRun) parts.push("--dry-run");
      if (untangleTarget.trim()) parts.push(untangleTarget.trim());
      return parts.join(" ");
    }
    if (tab === "rebase") {
      const parts = ["git", "rebase"];
      if (rebaseAutostash) parts.push("--autostash");
      parts.push(rebaseOnto.trim() || "<onto>");
      if (rebaseBranch.trim() && rebaseBranch.trim() !== snapshot.branch) {
        parts.push(rebaseBranch.trim());
      }
      return parts.join(" ");
    }
    // mcs
    const parts = ["git", "mcs", mcsAction];
    if (mcsAction === "derive") {
      parts.push("-y");
      if (mcsScope === "range" && mcsBase.trim()) {
        parts.push("--base", mcsBase.trim());
      }
      if (mcsScope === "recent" && mcsMaxCount.trim()) {
        parts.push("-n", mcsMaxCount.trim());
      }
      if (mcsScope === "all") parts.push("--all");
      if (mcsNoLlm) parts.push("--no-llm");
      if (mcsForce) parts.push("--force");
      if (mcsMetric !== "bytes") parts.push("--metric", mcsMetric);
      if ((mcsScope === "commit" || mcsScope === "range") && mcsTarget.trim()) {
        parts.push(mcsTarget.trim());
      }
    } else if (mcsAction === "verify") {
      if (mcsScope === "recent" && mcsMaxCount.trim()) {
        parts.push("-n", mcsMaxCount.trim());
      }
      if (mcsScope === "all") parts.push("--all");
      if (mcsPrune) parts.push("--prune");
      if (mcsScope === "range" && mcsBase.trim() && mcsTarget.trim()) {
        parts.push(`${mcsBase.trim()}..${mcsTarget.trim()}`);
      } else if (mcsScope === "commit" && mcsTarget.trim()) {
        parts.push(mcsTarget.trim());
      }
    } else if (mcsAction === "split") {
      if (mcsScope === "recent" && mcsMaxCount.trim()) {
        parts.push("-n", mcsMaxCount.trim());
      }
      if (mcsScope === "all") parts.push("--all");
      if (mcsForce) parts.push("--force");
      if (mcsScope === "range" && mcsBase.trim() && mcsTarget.trim()) {
        parts.push(`${mcsBase.trim()}..${mcsTarget.trim()}`);
      } else if (mcsScope === "commit" && mcsTarget.trim()) {
        parts.push(mcsTarget.trim());
      }
    } else if (mcsAction === "rm") {
      parts.push(mcsTarget.trim() || "HEAD");
    }
    return parts.join(" ");
  }, [
    tab,
    snapshot.branch,
    untangleTarget,
    untangleBase,
    untangleBranch,
    untangleEmitBranch,
    untangleReplace,
    untanglePerCommit,
    untangleNoLlm,
    untangleDryRun,
    rebaseBranch,
    rebaseOnto,
    rebaseAutostash,
    mcsAction,
    mcsScope,
    mcsTarget,
    mcsBase,
    mcsMaxCount,
    mcsNoLlm,
    mcsForce,
    mcsPrune,
    mcsMetric,
  ]);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setError("");
    setOutput("");
    setLastSuccessLabel("");
    try {
      if (tab === "untangle") {
        const res = await rpc<CommandActionResult>("untangle", {
          target: untangleTarget.trim() || undefined,
          base: untangleBase.trim() || undefined,
          branch: untangleBranch.trim() || undefined,
          emitBranch: untangleEmitBranch,
          replace: untangleReplace,
          perCommit: untanglePerCommit,
          noLlm: untangleNoLlm,
          dryRun: untangleDryRun,
        });
        setOutput(res.output);
        setLastSuccessLabel(
          untangleDryRun
            ? "Untangle dry run completed."
            : "Untangle completed and history refreshed.",
        );
        onSuccess(
          res.snapshot,
          untangleDryRun
            ? "Untangle dry run finished."
            : "Untangled target into atomic commits.",
        );
      } else if (tab === "rebase") {
        const onto = rebaseOnto.trim();
        if (!onto) {
          setError("Choose or enter a target base branch/ref to rebase onto.");
          setRunning(false);
          return;
        }
        const branchArg =
          rebaseBranch.trim() && rebaseBranch.trim() !== snapshot.branch
            ? rebaseBranch.trim()
            : undefined;
        const res = await rpc<CommandActionResult>("rebase", {
          onto,
          branch: branchArg,
          autostash: rebaseAutostash,
        });
        setOutput(res.output);
        const rebasedName = rebaseBranch.trim() || snapshot.branch || "HEAD";
        setLastSuccessLabel(`Rebased ${rebasedName} onto ${onto}.`);
        onSuccess(res.snapshot, `Rebased ${rebasedName} onto ${onto}.`);
      } else {
        const payload: Record<string, any> = {
          action: mcsAction,
        };
        if (mcsAction === "rm") {
          payload.target = mcsTarget.trim() || "HEAD";
        } else {
          if (mcsScope === "all") {
            payload.all = true;
          } else if (mcsScope === "recent") {
            payload.maxCount = mcsMaxCount.trim() || "5";
            if (mcsTarget.trim()) payload.target = mcsTarget.trim();
          } else if (mcsScope === "range") {
            if (mcsAction === "derive") {
              if (mcsBase.trim()) payload.base = mcsBase.trim();
              if (mcsTarget.trim()) payload.target = mcsTarget.trim();
            } else if (mcsBase.trim() && mcsTarget.trim()) {
              payload.target = `${mcsBase.trim()}..${mcsTarget.trim()}`;
            } else if (mcsTarget.trim()) {
              payload.target = mcsTarget.trim();
            }
          } else if (mcsTarget.trim()) {
            payload.target = mcsTarget.trim();
          }
          if (mcsAction === "derive") {
            payload.noLlm = mcsNoLlm;
            payload.force = mcsForce;
            payload.metric = mcsMetric;
          } else if (mcsAction === "verify") {
            payload.prune = mcsPrune;
          } else if (mcsAction === "split") {
            payload.force = mcsForce;
          }
        }
        const res = await rpc<CommandActionResult>("mcs", payload);
        setOutput(res.output);
        const label =
          mcsAction === "derive"
            ? "MCS analysis completed."
            : mcsAction === "verify"
              ? "MCS verification completed."
              : mcsAction === "split"
                ? "MCS split completed."
                : "MCS note removed.";
        setLastSuccessLabel(label);
        onSuccess(res.snapshot, label);
      }
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="scope-actions-modal">
      <span className="eyebrow">GIT-SCOPE COMMANDS</span>
      <h2>
        {tab === "untangle"
          ? "Untangle commits or branch"
          : tab === "rebase"
            ? "Rebase branch"
            : "Analyze commits for MCS generators"}
      </h2>
      <div
        className="segmented-toggle scope-actions-tabs"
        role="tablist"
        aria-label="Command category"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "untangle"}
          className={tab === "untangle" ? "active" : ""}
          disabled={running}
          onClick={() => {
            setTab("untangle");
            setError("");
          }}
        >
          <GitFork size={13} />
          Untangle
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rebase"}
          className={tab === "rebase" ? "active" : ""}
          disabled={running}
          onClick={() => {
            setTab("rebase");
            setError("");
          }}
        >
          <GitBranch size={13} />
          Rebase
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "mcs"}
          className={tab === "mcs" ? "active" : ""}
          disabled={running}
          onClick={() => {
            setTab("mcs");
            setError("");
          }}
        >
          <Sparkles size={13} />
          MCS Generators
        </button>
      </div>

      <form className="scope-actions-form" onSubmit={handleRun}>
        {tab === "untangle" && (
          <>
            <p>
              Decompose a commit, branch, or range into an ordered DAG of
              coherent atomic commits while preserving the exact final tree.
            </p>
            <div className="scope-field-grid">
              <label className="scope-field">
                <span>Target revision or range</span>
                <input
                  value={untangleTarget}
                  onChange={(e) => setUntangleTarget(e.target.value)}
                  placeholder="HEAD, commit SHA, branch, or main..feature"
                  disabled={running}
                />
                <div className="scope-quick-picks">
                  {selectedCommit && (
                    <button
                      type="button"
                      className="scope-chip"
                      onClick={() => setUntangleTarget(selectedCommit.slice(0, 12))}
                    >
                      Selected ({selectedCommit.slice(0, 7)})
                    </button>
                  )}
                  <button
                    type="button"
                    className="scope-chip"
                    onClick={() => setUntangleTarget(snapshot.branch || "HEAD")}
                  >
                    {snapshot.branch || "HEAD"}
                  </button>
                </div>
              </label>

              <label className="scope-field">
                <span>Base revision (optional)</span>
                <select
                  aria-label="Untangle base branch"
                  value={
                    snapshot.branches.some((b) => b.name === untangleBase)
                      ? untangleBase
                      : ""
                  }
                  disabled={running}
                  onChange={(e) => setUntangleBase(e.target.value)}
                >
                  <option value="">Default (parent of target)</option>
                  {snapshot.branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name} ({b.oid.slice(0, 7)})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="scope-field">
              <span>Output branch name (optional)</span>
              <input
                value={untangleBranch}
                onChange={(e) => setUntangleBranch(e.target.value)}
                placeholder="untangle/<short-id>"
                disabled={running}
              />
            </label>

            <div className="scope-checkbox-grid">
              <label className="scope-checkbox">
                <input
                  type="checkbox"
                  checked={untangleEmitBranch}
                  onChange={(e) => setUntangleEmitBranch(e.target.checked)}
                  disabled={running}
                />
                <span>Emit untangled branch</span>
              </label>
              <label className="scope-checkbox">
                <input
                  type="checkbox"
                  checked={untangleReplace}
                  onChange={(e) => setUntangleReplace(e.target.checked)}
                  disabled={running}
                />
                <span>Install git replace refs (show in-place)</span>
              </label>
              <label className="scope-checkbox">
                <input
                  type="checkbox"
                  checked={untanglePerCommit}
                  onChange={(e) => setUntanglePerCommit(e.target.checked)}
                  disabled={running}
                />
                <span>Explode each commit individually (--per-commit)</span>
              </label>
              <label className="scope-checkbox">
                <input
                  type="checkbox"
                  checked={untangleNoLlm}
                  onChange={(e) => setUntangleNoLlm(e.target.checked)}
                  disabled={running}
                />
                <span>Deterministic only (--no-llm)</span>
              </label>
              <label className="scope-checkbox">
                <input
                  type="checkbox"
                  checked={untangleDryRun}
                  onChange={(e) => setUntangleDryRun(e.target.checked)}
                  disabled={running}
                />
                <span>Dry run (no refs written)</span>
              </label>
            </div>
          </>
        )}

        {tab === "rebase" && (
          <>
            <p>
              Reapply commits from a branch on top of another base branch or
              commit.
            </p>
            <div className="scope-field-grid">
              <label className="scope-field">
                <span>Branch to rebase</span>
                <select
                  aria-label="Branch to rebase"
                  value={rebaseBranch}
                  disabled={running}
                  onChange={(e) => setRebaseBranch(e.target.value)}
                >
                  {!snapshot.branch && <option value="">HEAD (detached)</option>}
                  {snapshot.branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name}
                      {b.name === snapshot.branch ? " (current)" : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label className="scope-field">
                <span>Rebase onto</span>
                <input
                  aria-label="Rebase onto"
                  list="scope-rebase-onto-refs"
                  value={rebaseOnto}
                  onChange={(e) => setRebaseOnto(e.target.value)}
                  placeholder="main or commit SHA"
                  disabled={running}
                />
                <datalist id="scope-rebase-onto-refs">
                  {snapshot.branches.map((b) => (
                    <option key={b.name} value={b.name} />
                  ))}
                </datalist>
              </label>
            </div>

            <div className="scope-checkbox-grid">
              <label className="scope-checkbox">
                <input
                  type="checkbox"
                  checked={rebaseAutostash}
                  onChange={(e) => setRebaseAutostash(e.target.checked)}
                  disabled={running}
                />
                <span>Auto-stash dirty working tree changes (--autostash)</span>
              </label>
            </div>
          </>
        )}

        {tab === "mcs" && (
          <>
            <p>
              Derive, verify, or split Minimum Change Script (MCS) generators
              stored in <code>refs/notes/mcs</code>.
            </p>
            <div className="scope-field-grid">
              <label className="scope-field">
                <span>Action</span>
                <select
                  aria-label="MCS action"
                  value={mcsAction}
                  disabled={running}
                  onChange={(e) => setMcsAction(e.target.value as McsActionKind)}
                >
                  <option value="derive">Analyze &amp; derive MCS note</option>
                  <option value="verify">Verify existing MCS notes</option>
                  <option value="split">
                    Split commits into body + residual (git replace)
                  </option>
                  <option value="rm">Remove MCS note</option>
                </select>
              </label>

              {mcsAction !== "rm" && (
                <label className="scope-field">
                  <span>Commit selection</span>
                  <select
                    aria-label="MCS commit selection"
                    value={mcsScope}
                    disabled={running}
                    onChange={(e) => setMcsScope(e.target.value as McsScopeKind)}
                  >
                    <option value="commit">Single commit</option>
                    <option value="range">Commit range (base..target)</option>
                    <option value="recent">Last N commits (-n)</option>
                    <option value="all">All commits (--all)</option>
                  </select>
                </label>
              )}
            </div>

            {(mcsAction === "rm" ||
              mcsScope === "commit" ||
              mcsScope === "range") && (
              <div className="scope-field-grid">
                {mcsAction !== "rm" && mcsScope === "range" && (
                  <label className="scope-field">
                    <span>Base revision</span>
                    <input
                      aria-label="MCS base revision"
                      list="scope-mcs-refs"
                      value={mcsBase}
                      onChange={(e) => setMcsBase(e.target.value)}
                      placeholder="e.g. main or HEAD~5"
                      disabled={running}
                    />
                  </label>
                )}
                <label className="scope-field">
                  <span>
                    {mcsAction === "rm"
                      ? "Commit revision"
                      : mcsScope === "range"
                        ? "Target tip revision"
                        : "Target commit"}
                  </span>
                  <input
                    aria-label="MCS target commit"
                    list="scope-mcs-refs"
                    value={mcsTarget}
                    onChange={(e) => setMcsTarget(e.target.value)}
                    placeholder="HEAD or commit SHA"
                    disabled={running}
                  />
                  <div className="scope-quick-picks">
                    {selectedCommit && (
                      <button
                        type="button"
                        className="scope-chip"
                        onClick={() => setMcsTarget(selectedCommit.slice(0, 12))}
                      >
                        Selected ({selectedCommit.slice(0, 7)})
                      </button>
                    )}
                    <button
                      type="button"
                      className="scope-chip"
                      onClick={() => setMcsTarget("HEAD")}
                    >
                      HEAD
                    </button>
                  </div>
                </label>
                <datalist id="scope-mcs-refs">
                  {snapshot.branches.map((b) => (
                    <option key={b.name} value={b.name} />
                  ))}
                </datalist>
              </div>
            )}

            {mcsAction !== "rm" && mcsScope === "recent" && (
              <div className="scope-field-grid">
                <label className="scope-field">
                  <span>Number of commits (-n)</span>
                  <input
                    aria-label="Number of commits"
                    value={mcsMaxCount}
                    onChange={(e) => setMcsMaxCount(e.target.value)}
                    placeholder="5 or inf"
                    disabled={running}
                  />
                </label>
                <label className="scope-field">
                  <span>Starting from (optional)</span>
                  <input
                    aria-label="Starting ref"
                    value={mcsTarget}
                    onChange={(e) => setMcsTarget(e.target.value)}
                    placeholder="HEAD"
                    disabled={running}
                  />
                </label>
              </div>
            )}

            {mcsAction === "derive" && (
              <div className="scope-field-grid">
                <label className="scope-field">
                  <span>MDL metric</span>
                  <select
                    aria-label="MDL metric"
                    value={mcsMetric}
                    disabled={running}
                    onChange={(e) =>
                      setMcsMetric(e.target.value as "bytes" | "lines")
                    }
                  >
                    <option value="bytes">Bytes (default)</option>
                    <option value="lines">Lines</option>
                  </select>
                </label>
                <div className="scope-checkbox-grid compact">
                  <label className="scope-checkbox">
                    <input
                      type="checkbox"
                      checked={mcsNoLlm}
                      onChange={(e) => setMcsNoLlm(e.target.checked)}
                      disabled={running}
                    />
                    <span>Deterministic baseline (--no-llm)</span>
                  </label>
                  <label className="scope-checkbox">
                    <input
                      type="checkbox"
                      checked={mcsForce}
                      onChange={(e) => setMcsForce(e.target.checked)}
                      disabled={running}
                    />
                    <span>Overwrite existing notes (--force)</span>
                  </label>
                </div>
              </div>
            )}

            {mcsAction === "verify" && (
              <div className="scope-checkbox-grid">
                <label className="scope-checkbox">
                  <input
                    type="checkbox"
                    checked={mcsPrune}
                    onChange={(e) => setMcsPrune(e.target.checked)}
                    disabled={running}
                  />
                  <span>Prune invalid or low-savings MCS notes (--prune)</span>
                </label>
              </div>
            )}

            {mcsAction === "split" && (
              <div className="scope-checkbox-grid">
                <label className="scope-checkbox">
                  <input
                    type="checkbox"
                    checked={mcsForce}
                    onChange={(e) => setMcsForce(e.target.checked)}
                    disabled={running}
                  />
                  <span>Overwrite existing replace refs (--force)</span>
                </label>
              </div>
            )}
          </>
        )}

        <div className="scope-cmd-preview" title="Equivalent Git CLI command">
          <TerminalSquare size={13} />
          <code>{previewCommand}</code>
        </div>

        {error && (
          <div className="scope-action-error" role="alert">
            <AlertCircle size={15} />
            <pre>{error}</pre>
          </div>
        )}

        {lastSuccessLabel && (
          <div className="scope-action-success" role="status">
            <Check size={15} />
            <span>{lastSuccessLabel}</span>
          </div>
        )}

        {output && (
          <pre className="scope-action-output">{output}</pre>
        )}

        <div className="scope-actions-footer">
          <button
            type="button"
            className="secondary"
            disabled={running}
            onClick={onClose}
          >
            {lastSuccessLabel ? "Done" : "Cancel"}
          </button>
          <button type="submit" className="primary" disabled={running}>
            {running ? (
              <>
                <LoaderCircle size={14} className="spin" />
                Running…
              </>
            ) : (
              <>
                <Play size={14} />
                {tab === "untangle"
                  ? "Run untangle"
                  : tab === "rebase"
                    ? "Run rebase"
                    : mcsAction === "derive"
                      ? "Analyze MCS"
                      : mcsAction === "verify"
                        ? "Verify MCS"
                        : mcsAction === "split"
                          ? "Split commits"
                          : "Remove note"}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
