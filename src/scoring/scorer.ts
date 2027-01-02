import type { Node, Edge } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { ScoreResult, ScoringGraph, VerdictTier } from "@/types/scoring";
import type { NodeMetrics } from "@/types/simulation";
import { prepareGraph, reachableFrom, entryIds } from "@/engine/designGraph";
import { scoreScalability } from "./rules/scalability";
import { scoreAvailability } from "./rules/availability";
import { scoreLatency } from "./rules/latency";
import { scoreCost } from "./rules/cost";
import { scoreTradeoffs } from "./rules/tradeoffs";

/** Map a total to its verdict and tier. Exported so tests pin the thresholds. */
export function verdictTierOf(total: number): { verdict: string; tier: VerdictTier } {
  if (total >= 86) return { verdict: "Architect Level", tier: "architect" };
  if (total >= 71) return { verdict: "Excellent", tier: "excellent" };
  if (total >= 51) return { verdict: "Good", tier: "good" };
  if (total >= 31) return { verdict: "Decent", tier: "decent" };
  return { verdict: "Needs Work", tier: "needs-work" };
}

/**
 * Build the connectivity context shared by all scoring rules: a cleaned
 * adjacency map (component nodes only, no self-loops, parallel edges deduped)
 * and the set of nodes reachable from entry points. Presence-based rules use
 * the reachable set so a pile of disconnected components doesn't score points.
 *
 * Exported so the rules' budget tests build the graph the way the app does —
 * a hand-rolled copy once drifted from this and proved the invariant on a
 * graph the app never built.
 */
export function buildScoringGraph(
  nodes: Node<ComponentNodeData>[],
  edges: Edge[]
): ScoringGraph {
  const graph = prepareGraph(nodes, edges, { skipSelfLoops: true, sync: true });

  let reachable: Set<string>;
  if (!graph.hasEdges) {
    // No wiring at all: nothing is on a request path — except the trivial
    // single-node canvas, where the lone node is the whole system.
    reachable = nodes.length === 1 ? new Set([nodes[0].id]) : new Set();
  } else {
    // Entries: in-degree 0 with at least one outgoing edge — the same policy
    // the engine uses, so scorer-entries and engine-entries cannot disagree.
    reachable = reachableFrom(entryIds(graph, nodes), graph.adjacency);
  }

  return {
    adjacency: graph.adjacency,
    syncAdjacency: graph.syncAdjacency,
    syncInDegree: graph.syncInDegree,
    reachable,
  };
}

export function scoreDesign(
  nodes: Node<ComponentNodeData>[],
  edges: Edge[],
  /**
   * Metrics from the latest simulation, when one has run. Passed explicitly so
   * the cost rule's capacity check is an ordering contract in the interface,
   * not a hidden read of runtime fields written back onto node data.
   */
  metrics?: Map<string, NodeMetrics> | null
): ScoreResult {
  if (nodes.length === 0) {
    return {
      total: 0,
      categories: [],
      verdict: "Empty Canvas",
      tier: "empty",
      summary: "Add components to the canvas to get a score.",
    };
  }

  const graph = buildScoringGraph(nodes, edges);

  const categories = [
    scoreScalability(nodes, edges, graph),
    scoreAvailability(nodes, edges, graph),
    scoreLatency(nodes, edges, graph),
    scoreCost(nodes, edges, graph, metrics),
    scoreTradeoffs(nodes, edges, graph),
  ];

  // Clamp each category score to [0, maxScore]
  for (const c of categories) {
    c.score = Math.max(0, Math.min(c.score, c.maxScore));
  }

  const rawTotal = categories.reduce((sum, c) => sum + c.score, 0);
  const total = Math.max(0, Math.min(rawTotal, 100));
  const { verdict, tier } = verdictTierOf(total);

  const totalFeedback = categories.flatMap((c) => c.feedback);
  const summary =
    totalFeedback.length === 0
      ? "Outstanding system design! All criteria met."
      : `${totalFeedback.length} suggestion${totalFeedback.length > 1 ? "s" : ""} for improvement.`;

  return { total, categories, verdict, tier, summary };
}
