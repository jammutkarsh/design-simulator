import type { Edge, Node } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { NodeMetrics } from "@/types/simulation";

/**
 * One preparation of a directed design graph.
 *
 * The same "component-only, deduped, optionally sync-only adjacency with entry
 * nodes and reachability" used to be reimplemented six times — in the
 * simulator, the scorer, the latency rule, reference-solution layout, and a
 * test copy — each with its own dialect of edge cleaning. This module is the
 * single implementation; callers state their policy as options and share the
 * walks (reachability, longest-path latency, hop depth, layout depths).
 */

export interface PreparedGraph {
  /** Directed adjacency between the given nodes. */
  adjacency: Map<string, string[]>;
  /**
   * Adjacency over sync edges only (async edges excluded). Populated when
   * built with `sync` — async hops are not on the user-facing request path.
   */
  syncAdjacency: Map<string, string[]>;
  inDegree: Map<string, number>;
  /** In-degree over sync edges only, consistent with `syncAdjacency`. */
  syncInDegree: Map<string, number>;
  /** At least one valid edge exists between known nodes. */
  hasEdges: boolean;
}

export interface PrepareOptions {
  /** Also build the sync-only adjacency. */
  sync?: boolean;
  /** Drop self-loop edges. The simulator historically kept them; scoring drops them. */
  skipSelfLoops?: boolean;
  /** Dedupe parallel edges between the same pair. Default true. */
  dedupe?: boolean;
}

/**
 * Build the cleaned adjacency structures.
 *
 * Edges whose endpoints are not among the given nodes are skipped (text nodes
 * and stale edges must not inflate in-degree or flag false cycles). Parallel
 * edges are deduped so traffic is not double-counted.
 */
export function prepareGraph(
  nodes: Node<ComponentNodeData>[],
  edges: Edge[],
  options: PrepareOptions = {},
): PreparedGraph {
  const { sync = false, skipSelfLoops = false, dedupe = true } = options;

  const nodeIds = new Set<string>();
  const adjacency = new Map<string, string[]>();
  const syncAdjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const syncInDegree = new Map<string, number>();
  for (const node of nodes) {
    nodeIds.add(node.id);
    adjacency.set(node.id, []);
    syncAdjacency.set(node.id, []);
    inDegree.set(node.id, 0);
    syncInDegree.set(node.id, 0);
  }

  const seen = new Set<string>();
  const seenSync = new Set<string>();
  let hasEdges = false;
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    if (skipSelfLoops && edge.source === edge.target) continue;
    const key = `${edge.source}->${edge.target}`;
    if (!dedupe || !seen.has(key)) {
      seen.add(key);
      hasEdges = true;
      adjacency.get(edge.source)!.push(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
    if (sync && edge.data?.async !== true && !seenSync.has(key)) {
      seenSync.add(key);
      syncAdjacency.get(edge.source)!.push(edge.target);
      syncInDegree.set(edge.target, (syncInDegree.get(edge.target) ?? 0) + 1);
    }
  }

  return { adjacency, syncAdjacency, inDegree, syncInDegree, hasEdges };
}

/**
 * Entry nodes per the simulator's rule: in-degree 0 AND at least one outgoing
 * edge, so a fully disconnected node is not an entry and does not steal
 * traffic from the real request path. When the canvas has no valid edges at
 * all, every root is an entry.
 */
export function entryIds(
  graph: PreparedGraph,
  nodes: Node<ComponentNodeData>[],
): string[] {
  return nodes
    .filter(
      (n) =>
        (graph.inDegree.get(n.id) ?? 0) === 0 &&
        (!graph.hasEdges || (graph.adjacency.get(n.id)?.length ?? 0) > 0),
    )
    .map((n) => n.id);
}

/** Every node reachable from the given entries over the given adjacency. */
export function reachableFrom(
  entries: string[],
  adjacency: Map<string, string[]>,
): Set<string> {
  const reachable = new Set<string>(entries);
  const queue = [...entries];
  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    for (const child of adjacency.get(id) ?? []) {
      if (!reachable.has(child)) {
        reachable.add(child);
        queue.push(child);
      }
    }
  }
  return reachable;
}

/**
 * Longest-path latency over the synchronous edge graph, starting from the
 * simulation's entry nodes. Nodes only reachable via async edges don't
 * contribute — async work isn't on the user-facing request path.
 */
export function longestPathLatency(
  entryIds: string[],
  syncAdjacency: Map<string, string[]>,
  metrics: Map<string, NodeMetrics>,
): number {
  if (entryIds.length === 0) return 0;

  // BFS reachable set from entries over sync edges
  const reachable = reachableFrom(entryIds, syncAdjacency);

  // In-degree restricted to the reachable subgraph (edges from unreachable
  // nodes must not block Kahn's ordering)
  const inDeg = new Map<string, number>();
  for (const id of reachable) inDeg.set(id, 0);
  for (const id of reachable) {
    for (const child of syncAdjacency.get(id) ?? []) {
      if (reachable.has(child)) {
        inDeg.set(child, (inDeg.get(child) ?? 0) + 1);
      }
    }
  }

  const dist = new Map<string, number>();
  const queue: string[] = [];
  for (const id of entryIds) {
    queue.push(id);
    dist.set(id, metrics.get(id)?.latencyMs ?? 0);
  }

  const done = new Set<string>();
  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    if (done.has(id)) continue;
    done.add(id);

    const currentDist = dist.get(id) ?? 0;
    for (const childId of syncAdjacency.get(id) ?? []) {
      if (!reachable.has(childId)) continue;
      const childLatency = metrics.get(childId)?.latencyMs ?? 0;
      const newDist = currentDist + childLatency;
      if (newDist > (dist.get(childId) ?? 0)) {
        dist.set(childId, newDist);
      }
      const newDeg = (inDeg.get(childId) ?? 1) - 1;
      inDeg.set(childId, newDeg);
      if (newDeg === 0) {
        queue.push(childId);
      }
    }
  }

  return dist.size === 0 ? 0 : Math.max(0, ...dist.values());
}

/**
 * Longest chain of synchronous hops. Edges touching unknown nodes are ignored
 * and parallel edges deduped by the graph preparation. If a cycle prevents
 * full processing, depth is reported as the worst case (every node serialized)
 * and flagged so the caller doesn't award hop bonuses.
 */
export function hopDepth(
  nodes: Node<ComponentNodeData>[],
  adjacency: Map<string, string[]>,
  inDegree: Map<string, number>,
): { depth: number; cyclic: boolean } {
  const dist = new Map<string, number>();
  const remaining = new Map(inDegree);
  const queue: string[] = [];

  for (const node of nodes) {
    if ((remaining.get(node.id) ?? 0) === 0) {
      queue.push(node.id);
      dist.set(node.id, 1);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    for (const child of adjacency.get(id) ?? []) {
      const newDist = (dist.get(id) ?? 1) + 1;
      if (newDist > (dist.get(child) ?? 0)) dist.set(child, newDist);
      const newDeg = (remaining.get(child) ?? 1) - 1;
      remaining.set(child, newDeg);
      if (newDeg === 0) queue.push(child);
    }
  }

  if (head < nodes.length) {
    // Some nodes never resolved — there's a cycle; assume worst-case depth.
    return { depth: nodes.length, cyclic: true };
  }
  return { depth: Math.max(0, ...dist.values()), cyclic: false };
}

/**
 * Longest-path depth per node with a visit cap, so cycles terminate: a node
 * can only be pushed deeper a bounded number of times, so a cycle settles
 * instead of looping forever. A graph that is entirely a cycle has no
 * in-degree-0 node; start somewhere.
 */
export function layoutDepthMap(
  nodes: Node<ComponentNodeData>[],
  adjacency: Map<string, string[]>,
  inDegree: Map<string, number>,
): Map<string, number> {
  const depth = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  if (nodes.length === 0) return depth;

  const visits = new Map<string, number>();
  const queue = nodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .map((n) => n.id);
  if (queue.length === 0) queue.push(nodes[0].id);

  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    const seen = (visits.get(id) ?? 0) + 1;
    visits.set(id, seen);
    if (seen > nodes.length) continue;
    for (const child of adjacency.get(id) ?? []) {
      const candidate = (depth.get(id) ?? 0) + 1;
      if (candidate > (depth.get(child) ?? 0)) {
        depth.set(child, candidate);
        queue.push(child);
      }
    }
  }

  return depth;
}
