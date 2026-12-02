/** Derive display graph data from a real Experience document (for the Architect's Inspect step). */
import type { Experience } from "@poltergeist/shared";
import type { GraphEdge, GraphNode } from "../../architect/StoryGraph.tsx";

export function toGraph(e: Experience): { nodes: GraphNode[]; edges: GraphEdge[]; startId: string } {
  const nodes: GraphNode[] = e.nodes.map((n) => {
    const migrate = n.onEnter.find((a) => a.type === "migrateToRole");
    const ends = n.onEnter.some((a) => a.type === "endExperience");
    const kind: GraphNode["kind"] = n.id === e.startNodeId ? "start" : ends ? "end" : n.activePuzzleIds.length ? "puzzle" : "action";
    const label = ends ? "Release" : n.id === e.startNodeId ? "Awaken" : n.activePuzzleIds.length ? "Riddle" : "Task";
    return { id: n.id, label, kind, vessel: migrate && migrate.type === "migrateToRole" ? migrate.role : undefined };
  });
  const edges: GraphEdge[] = e.nodes.flatMap((n) =>
    n.edges.map((ed) => ({
      from: n.id,
      to: ed.targetNodeId,
      label: ed.trigger.type === "puzzleSolved" ? "solved" : ed.trigger.type === "clueUnlocked" ? "clue found" : ed.trigger.kind,
    })),
  );
  return { nodes, edges, startId: e.startNodeId };
}
