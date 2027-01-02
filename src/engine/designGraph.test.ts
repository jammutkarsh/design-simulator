import { describe, it, expect } from "vitest";
import {
  entryIds,
  hopDepth,
  layoutDepthMap,
  longestPathLatency,
  prepareGraph,
  reachableFrom,
} from "@/engine/designGraph";
import { testNode, testEdge } from "@/engine/testFixtures";
import { buildScoringGraph } from "@/scoring/scorer";
import { runSimulation } from "@/engine/simulator";

const N = (id: string) => testNode(id, "ec2");

describe("prepareGraph", () => {
  it("drops edges touching unknown nodes and dedupes parallel edges", () => {
    const g = prepareGraph([N("a"), N("b")], [
      testEdge("a", "b"),
      { id: "dup", source: "a", target: "b" },
      testEdge("a", "ghost"),
    ]);
    expect(g.adjacency.get("a")).toEqual(["b"]);
    expect(g.inDegree.get("b")).toBe(1);
    expect(g.hasEdges).toBe(true);
  });

  it("keeps self-loops by default and drops them on request", () => {
    const nodes = [N("a")];
    const kept = prepareGraph(nodes, [testEdge("a", "a")]);
    expect(kept.adjacency.get("a")).toEqual(["a"]);
    const dropped = prepareGraph(nodes, [testEdge("a", "a")], { skipSelfLoops: true });
    expect(dropped.adjacency.get("a")).toEqual([]);
  });

  it("builds a sync view whose in-degrees agree with it", () => {
    const edges = [
      testEdge("a", "b"),
      { id: "a2c", source: "a", target: "c", data: { async: true } },
    ];
    const g = prepareGraph([N("a"), N("b"), N("c")], edges, { sync: true });
    expect(g.syncAdjacency.get("a")).toEqual(["b"]);
    expect(g.syncInDegree.get("b")).toBe(1);
    expect(g.syncInDegree.get("c")).toBe(0);
  });
});

describe("entryIds", () => {
  it("is in-degree 0 with an outgoing edge when the graph has edges", () => {
    const nodes = [N("a"), N("b"), N("lonely")];
    const g = prepareGraph(nodes, [testEdge("a", "b")]);
    expect(entryIds(g, nodes)).toEqual(["a"]);
  });

  it("treats every root as an entry when nothing is wired", () => {
    const nodes = [N("a"), N("b")];
    const g = prepareGraph(nodes, []);
    expect(entryIds(g, nodes).sort()).toEqual(["a", "b"]);
  });
});

describe("reachableFrom", () => {
  it("follows chains and ignores islands", () => {
    const nodes = [N("a"), N("b"), N("c"), N("island")];
    const g = prepareGraph(nodes, [testEdge("a", "b"), testEdge("b", "c")]);
    const reached = reachableFrom(["a"], g.adjacency);
    expect([...reached].sort()).toEqual(["a", "b", "c"]);
  });
});

describe("hopDepth", () => {
  it("measures the longest chain and flags cycles", () => {
    const line = prepareGraph([N("a"), N("b"), N("c")], [testEdge("a", "b"), testEdge("b", "c")]);
    expect(hopDepth([N("a"), N("b"), N("c")], line.adjacency, line.inDegree)).toEqual({
      depth: 3,
      cyclic: false,
    });

    const cycle = prepareGraph([N("a"), N("b")], [testEdge("a", "b"), testEdge("b", "a")]);
    expect(hopDepth([N("a"), N("b")], cycle.adjacency, cycle.inDegree).cyclic).toBe(true);
  });
});

describe("layoutDepthMap", () => {
  it("terminates on a pure cycle", () => {
    const g = prepareGraph([N("a"), N("b")], [testEdge("a", "b"), testEdge("b", "a")]);
    const depths = layoutDepthMap([N("a"), N("b")], g.adjacency, g.inDegree);
    expect(depths.size).toBe(2);
  });
});

describe("longestPathLatency", () => {
  it("sums the longest synchronous chain only", () => {
    const nodes = [N("a"), N("b"), N("c")];
    const edges = [
      testEdge("a", "b"),
      testEdge("b", "c"),
      { id: "a2c", source: "a", target: "c", data: { async: true } },
    ];
    const g = prepareGraph(nodes, edges, { sync: true });
    const metrics = runSimulation(nodes, edges, 100, 1).nodeMetrics;
    const total = longestPathLatency(["a"], g.syncAdjacency, metrics);
    const a = metrics.get("a")!.latencyMs;
    const b = metrics.get("b")!.latencyMs;
    const c = metrics.get("c")!.latencyMs;
    expect(total).toBeCloseTo(a + b + c, 6);
  });
});

describe("scorer entries agree with engine entries", () => {
  it("builds the same entry set the simulator uses", () => {
    const nodes = [N("a"), N("b"), N("lonely")];
    const edges = [testEdge("a", "b")];
    const scoring = buildScoringGraph(nodes, edges);
    const engine = prepareGraph(nodes, edges);
    const engineEntries = entryIds(engine, nodes);
    const scoringEntries = [...scoring.adjacency.entries()]
      .filter(([id, children]) => children.length > 0 && engine.inDegree.get(id) === 0)
      .map(([id]) => id);
    expect(scoringEntries).toEqual(engineEntries);
    // And reachability agrees on the wired path.
    expect(scoring.reachable.has("lonely")).toBe(false);
    expect(scoring.reachable.has("b")).toBe(true);
  });
});
