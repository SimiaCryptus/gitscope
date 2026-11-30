import { useMemo } from "react";
import { linkVertical } from "d3";
import {
  formatCompressionPct,
  formatMcsTooltip,
  layout,
} from "./algorithms";
import type { Commit, Snapshot } from "./types";

const colors = [
  "var(--color-brand)",
  "var(--color-accent)",
  "var(--color-info)",
  "var(--color-warning)",
  "var(--color-rose)",
];
const ROW_HEIGHT = 62;
const LANE_STEP = 24;
const START_X = 20;
const LABEL_GAP = 16;

export default function Graph({
  snapshot,
  commits,
  badges,
  colorMode = "all",
  selected,
  onSelect,
  query,
}: {
  snapshot: Snapshot;
  commits?: Commit[];
  badges?: Map<string, { label: string; kind: "ahead" | "behind" | "base" }>;
  colorMode?: "all" | "branch" | "compare";
  selected: string;
  onSelect: (oid: string) => void;
  query: string;
}) {
  const sourceCommits = commits ?? snapshot.commits;
  const resolveNodeColor = (oid: string, lane: number): string => {
    if (colorMode === "branch") {
      return "var(--color-brand)";
    }
    if (colorMode === "compare") {
      const kind = badges?.get(oid)?.kind;
      if (kind === "ahead") return "var(--color-brand)";
      if (kind === "behind") return "var(--color-danger)";
      if (kind === "base") return "var(--color-info)";
      return "var(--color-text-muted)";
    }
    return colors[lane % colors.length];
  };
  const { nodes, edges, graphWidth, minTableWidth, totalHeight } =
    useMemo(() => {
      const laidOut = layout(sourceCommits);
      const map = new Map(laidOut.map((n) => [n.oid, n]));
      const link = linkVertical<
        { source: { x: number; y: number }; target: { x: number; y: number } },
        { x: number; y: number }
      >()
        .x((d) => d.x)
        .y((d) => d.y);

      const builtEdges: { key: string; d: string; color: string }[] = [];
      for (const n of laidOut) {
        const edgeColor = resolveNodeColor(n.oid, n.lane);
        for (const p of n.parents) {
          const parent = map.get(p);
          if (!parent) continue;
          const d = link({
            source: {
              x: START_X + n.lane * LANE_STEP,
              y: n.index * ROW_HEIGHT + ROW_HEIGHT / 2,
            },
            target: {
              x: START_X + parent.lane * LANE_STEP,
              y: parent.index * ROW_HEIGHT + ROW_HEIGHT / 2,
            },
          });
          if (d) {
            builtEdges.push({
              key: `${n.oid}-${p}`,
              d,
              color: edgeColor,
            });
          }
        }
      }

      const maxLane = Math.max(0, ...laidOut.map((n) => n.lane));
      const maxNodeX = START_X + maxLane * LANE_STEP;
      const gWidth = maxNodeX + 24;
      const minWidth = Math.max(490, maxNodeX + LABEL_GAP + 280);
      return {
        nodes: laidOut,
        edges: builtEdges,
        graphWidth: gWidth,
        minTableWidth: minWidth,
        totalHeight: laidOut.length * ROW_HEIGHT,
      };
    }, [sourceCommits, colorMode, badges]);

  const branchesByOid = useMemo(() => {
    const map = new Map<string, Snapshot["branches"]>();
    for (const b of snapshot.branches) {
      const list = map.get(b.oid) || [];
      list.push(b);
      map.set(b.oid, list);
    }
    return map;
  }, [snapshot.branches]);

  const tagsByOid = useMemo(() => {
    const map = new Map<string, Snapshot["tags"]>();
    for (const t of snapshot.tags) {
      const list = map.get(t.oid) || [];
      list.push(t);
      map.set(t.oid, list);
    }
    return map;
  }, [snapshot.tags]);

  const normalizedQuery = query.trim().toLowerCase();

  return (
    <div
      className="graph-table"
      style={{ minWidth: minTableWidth, height: totalHeight }}
    >
      <svg
        className="graph-edges"
        width={graphWidth}
        height={totalHeight}
        aria-hidden="true"
      >
        {edges.map((e) => (
          <path
            key={e.key}
            d={e.d}
            fill="none"
            stroke={e.color}
            strokeWidth={2}
            opacity={0.65}
          />
        ))}
      </svg>

      <div className="commit-rows">
        {nodes.map((n) => {
          const nodeX = START_X + n.lane * LANE_STEP;
          const isSelected = selected === n.oid;
          const matchesQuery =
            !normalizedQuery ||
            `${n.message} ${n.oid} ${n.author}`
              .toLowerCase()
              .includes(normalizedQuery);
          const nodeBranches = branchesByOid.get(n.oid) || [];
          const nodeTags = tagsByOid.get(n.oid) || [];
          const badge = badges?.get(n.oid);

          return (
            <button
              className={"commit-row " + (isSelected ? "selected" : "")}
              style={{
                paddingLeft: nodeX + LABEL_GAP,
                opacity: matchesQuery ? 1 : 0.25,
              }}
              key={n.oid}
              onClick={() => onSelect(n.oid)}
            >
              <span className="commit-content">
                <span className="commit-summary">
                  <b title={n.message}>{n.message}</b>
                  {(nodeBranches.length > 0 ||
                    nodeTags.length > 0 ||
                    snapshot.head === n.oid ||
                    badge ||
                    n.mcs) && (
                    <span className="ref-list">
                      {badge && (
                        <em className={`ref compare-${badge.kind}`}>
                          {badge.label}
                        </em>
                      )}
                      {n.mcs && (
                        <em
                          className="ref mcs"
                          title={formatMcsTooltip(n.mcs)}
                        >
                          MCS {formatCompressionPct(n.mcs.compressionPct)}
                        </em>
                      )}
                      {nodeBranches.map((b) => (
                        <em
                          className={
                            b.name === snapshot.branch ? "ref current" : "ref"
                          }
                          key={b.name}
                        >
                          {b.name}
                        </em>
                      ))}
                      {nodeTags.map((t) => (
                        <em className="ref tag" key={t.name}>
                          {t.name}
                        </em>
                      ))}
                      {snapshot.head === n.oid && (
                        <em className="head-label">HEAD</em>
                      )}
                    </span>
                  )}
                </span>
                <span className="commit-meta">
                  <span className="commit-author">{n.author}</span>
                  <code>{n.oid.slice(0, 7)}</code>
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <svg
        className="graph-nodes"
        width={graphWidth}
        height={totalHeight}
        aria-label="Commit ancestry graph"
        role="img"
      >
        {nodes.map((n) => {
          const cx = START_X + n.lane * LANE_STEP;
          const cy = n.index * ROW_HEIGHT + ROW_HEIGHT / 2;
          const color = resolveNodeColor(n.oid, n.lane);
          const isSelected = selected === n.oid;
          const matchesQuery =
            !normalizedQuery ||
            `${n.message} ${n.oid} ${n.author}`
              .toLowerCase()
              .includes(normalizedQuery);

          return (
            <g
              key={n.oid}
              className={"graph-node" + (isSelected ? " selected" : "")}
              data-oid={n.oid}
              opacity={matchesQuery ? 1 : 0.25}
              onClick={() => onSelect(n.oid)}
            >
              <title>{`${n.oid.slice(0, 7)} — ${n.message}`}</title>
              <circle cx={cx} cy={cy} r={12} fill="transparent" />
              <circle
                className="graph-node-dot"
                cx={cx}
                cy={cy}
                r={isSelected ? 7 : 5}
                fill={isSelected ? color : "var(--color-surface-1)"}
                stroke={color}
                strokeWidth={2.5}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
