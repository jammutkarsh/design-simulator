/**
 * Connectivity context computed once per scoring run and shared by all rules.
 * Built from component nodes only — edges referencing unknown nodes (e.g. text
 * annotations) and self-loops are excluded, and parallel edges are deduped.
 */
export interface ScoringGraph {
  /** Directed adjacency between component nodes. */
  adjacency: Map<string, string[]>;
  /** Sync-only adjacency (async edges excluded) — carried so rules never re-prepare the graph. */
  syncAdjacency: Map<string, string[]>;
  /** In-degree over sync edges only, consistent with syncAdjacency. */
  syncInDegree: Map<string, number>;
  /**
   * Node ids reachable from entry nodes (in-degree 0 with at least one
   * outgoing edge). Empty when the canvas has no edges, unless the canvas
   * holds exactly one node.
   */
  reachable: Set<string>;
}

export interface CategoryScore {
  category: string;
  score: number; // 0-20
  maxScore: number; // 20
  feedback: string[];
  passed: string[];
}

/** Score tiers — the domain concept; presentation derives from this in the UI. */
export type VerdictTier =
  | "architect"
  | "excellent"
  | "good"
  | "decent"
  | "needs-work"
  | "empty";

export interface ScoreResult {
  total: number; // 0-100
  categories: CategoryScore[];
  verdict: string;
  /** Tier the total falls into — colors stay on the UI side of the seam. */
  tier: VerdictTier;
  summary: string;
}
