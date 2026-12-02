import "./story-graph.css";

/** Display-only graph data (derived from an experience by the caller; not an engine contract). */
export interface GraphNode {
  id: string;
  label: string;
  kind: "start" | "puzzle" | "action" | "end";
  vessel?: string;
}
export interface GraphEdge {
  from: string;
  to: string;
  label: string;
}

const COL = 150;
const ROW = 78;
const PAD = 40;

/** Read-only story graph: columns by distance from the start, rows for branches. */
export function StoryGraph({ nodes, edges, startId }: { nodes: GraphNode[]; edges: GraphEdge[]; startId: string }) {
  const depth = new Map<string, number>([[startId, 0]]);
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges.filter((x) => x.from === id)) {
      if (!depth.has(e.to)) {
        depth.set(e.to, depth.get(id)! + 1);
        queue.push(e.to);
      }
    }
  }
  const columns = new Map<number, string[]>();
  for (const n of nodes) {
    const d = depth.get(n.id) ?? -1; // unreachable nodes are drawn in their own column, flagged
    columns.set(d, [...(columns.get(d) ?? []), n.id]);
  }
  const maxRows = Math.max(1, ...[...columns.values()].map((c) => c.length));
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, ids] of columns) {
    ids.forEach((id, i) => {
      const col = d < 0 ? columns.size : d;
      pos.set(id, { x: PAD + col * COL, y: PAD + (i + (maxRows - ids.length) / 2) * ROW });
    });
  }
  const width = PAD * 2 + Math.max(...[...pos.values()].map((p) => p.x), 0);
  const height = PAD * 2 + (maxRows - 1) * ROW;

  return (
    <svg className="story-graph" viewBox={`0 0 ${width} ${height + 20}`} role="img" aria-label={`Story graph with ${nodes.length} steps`}>
      {edges.map((e, i) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) return null;
        const mx = (a.x + b.x) / 2;
        return (
          <g key={i} className="story-graph__edge">
            <path d={`M${a.x} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`} />
            <text x={mx} y={(a.y + b.y) / 2 - 6} textAnchor="middle">
              {e.label}
            </text>
          </g>
        );
      })}
      {nodes.map((n) => {
        const p = pos.get(n.id)!;
        const unreachable = !depth.has(n.id);
        return (
          <g key={n.id} className={`story-graph__node story-graph__node--${n.kind} ${unreachable ? "is-unreachable" : ""}`} transform={`translate(${p.x} ${p.y})`}>
            <circle r={n.kind === "start" || n.kind === "end" ? 15 : 12} />
            <text y={30} textAnchor="middle" className="story-graph__label">
              {n.label}
            </text>
            {n.vessel && (
              <text y={44} textAnchor="middle" className="story-graph__vessel">
                {n.vessel}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
