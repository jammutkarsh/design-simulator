import type { Node, Edge } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { CategoryScore, ScoringGraph } from "@/types/scoring";
import { nodeIs, presenceOf, ruleContext } from "@/scoring/concepts";
import { hopDepth } from "@/engine/designGraph";

// Point budget (max 20): CDN 3 + cache-before-DB 4 + hop count 4 + DNS 1 +
// async offloading 4 + load balancer 2 + low-latency store 2 = 20
export function scoreLatency(
  nodes: Node<ComponentNodeData>[],
  _edges: Edge[],
  graph: ScoringGraph
): CategoryScore {
  const feedback: string[] = [];
  const passed: string[] = [];
  let score = 0;

  const ctx = ruleContext(nodes, graph);
  const { connectedNodes, placedIds } = ctx;

  // CDN for static content (3 pts)
  const cdn = presenceOf(ctx, "cdn");
  if (cdn === "connected") {
    score += 3;
    passed.push("CDN serves content from edge locations, cutting latency from 200ms+ to <20ms for static assets");
  } else if (cdn === "placed") {
    feedback.push(
      "You placed a CDN but it isn't connected to the request path. Put it in front of your origin (e.g., DNS → CDN → Load Balancer) so users actually hit the edge first."
    );
  } else {
    feedback.push(
      "Add a CDN (CloudFront, Cloudflare, Google Cloud CDN) to serve static content from edge locations close to users. Without a CDN, every request travels to your origin server — a user in Tokyo hitting a US-East server adds 150-200ms of network latency alone."
    );
  }

  // Cache before DB (4 pts)
  const adj = graph.adjacency;
  const cacheNodes = connectedNodes.filter((n) => nodeIs(n, "cache"));
  const dbNodes = connectedNodes.filter((n) => nodeIs(n, "sql-db") || nodeIs(n, "nosql-db"));
  const cacheNodeIds = new Set(cacheNodes.map((c) => c.id));
  const dbNodeIds = new Set(dbNodes.map((d) => d.id));
  // (a) Look-through wiring: a DB is reachable within 2 hops from a cache
  const cacheInFront = cacheNodes.some((c) => {
    const hop1 = adj.get(c.id) ?? [];
    if (hop1.some((id) => dbNodeIds.has(id))) return true;
    return hop1.some((mid) => (adj.get(mid) ?? []).some((id) => dbNodeIds.has(id)));
  });
  // (b) Cache-aside wiring: some node fans out to both a cache and a DB
  //     (the app checks the cache first, falls back to the DB on a miss)
  const cacheAside = connectedNodes.some((n) => {
    const children = adj.get(n.id) ?? [];
    return (
      children.some((id) => cacheNodeIds.has(id)) &&
      children.some((id) => dbNodeIds.has(id))
    );
  });
  const cacheBeforeDB =
    cacheNodes.length > 0 && dbNodes.length > 0 && (cacheInFront || cacheAside);
  if (cacheBeforeDB) {
    score += 4;
    passed.push("Cache intercepts reads before hitting the database — memory access (~1ms) vs disk (~5-10ms)");
  } else if (cacheNodes.length > 0) {
    score += 1;
    feedback.push(
      "Your cache exists but isn't positioned to intercept reads before the database. Connect your App Server to both Cache and DB so it checks the cache first. A cache hit returns in ~1ms; a DB query takes 5-10ms or more — that's a 5-10x latency improvement on every cached read."
    );
  } else if (placedIds.has("cache")) {
    feedback.push(
      "You placed a Cache but it isn't connected to the request path. Connect your App Server to both Cache and DB (cache-aside) so reads check the cache first."
    );
  } else {
    feedback.push(
      "Add ElastiCache between your application tier and the database. In-memory reads are sub-millisecond against single-digit milliseconds from disk, and at a typical 85% hit rate the database sees only 15% of reads."
    );
  }

  // Minimal hops on the synchronous request path (4 pts; async edges excluded).
  // The scorer already prepared the sync graph — no second preparation.
  const { depth: maxDepth, cyclic } = hopDepth(
    nodes,
    graph.syncAdjacency,
    graph.syncInDegree
  );
  if (cyclic) {
    feedback.push(
      "Your design contains a cycle — requests could loop forever, so the hop count can't be credited. Break the cycle (for example, make the back-edge asynchronous via a queue) to earn these points."
    );
  } else if (maxDepth <= 6) {
    score += 4;
    passed.push("Request path has a lean hop count (" + maxDepth + " layers) — minimal serialized latency");
  } else if (maxDepth <= 8) {
    score += 2;
    passed.push("Request path has an acceptable hop count (" + maxDepth + " layers)");
  } else {
    feedback.push(
      `Request path has ${maxDepth} sequential hops — each hop adds latency (network round-trip + processing time). Consider whether all layers are necessary, or if some can be combined. Every unnecessary hop adds 2-10ms to p99 latency.`
    );
  }

  // DNS entry point (1 pt)
  const dns = presenceOf(ctx, "dns");
  if (dns === "connected") {
    score += 1;
    passed.push("DNS-based geo-routing can direct users to the nearest region, reducing cross-region latency");
  } else if (dns === "placed") {
    feedback.push(
      "You placed DNS but it isn't connected to the request path. Make it the entry point (DNS → CDN/Load Balancer) so geo-routing actually applies."
    );
  } else {
    feedback.push(
      "Add DNS with geo-routing (Route 53, Cloud DNS) to direct users to the nearest region. DNS alone isn't a latency optimization, but DNS-based geo-routing can reduce cross-region latency by 50-150ms for international users."
    );
  }

  // Async offloading heavy work (4 pts)
  const queue = presenceOf(ctx, "message-queue");
  if (queue === "connected") {
    score += 4;
    passed.push("Message queue offloads heavy processing from the request path, keeping responses fast");
  } else if (queue === "placed") {
    feedback.push(
      "You placed a Message Queue but it isn't connected to the request path. Connect a producer (e.g., App Server) to it so heavy work can actually be enqueued instead of blocking responses."
    );
  } else {
    feedback.push(
      "Add a Message Queue to offload heavy processing (transcoding, emails, analytics) from the synchronous request path. If your API handler does all the work inline, a 2-second transcoding job blocks the response for 2 seconds. Enqueue it and respond immediately."
    );
  }

  // Load balancer for connection reuse (2 pts)
  const lb = presenceOf(ctx, "load-balancer");
  if (lb === "connected") {
    score += 2;
    passed.push("Load balancer enables connection pooling and keep-alive, though it adds an extra network hop");
  } else if (lb === "placed") {
    feedback.push(
      "You placed a Load Balancer but it isn't connected to the request path. Wire traffic through it so connection pooling and keep-alive actually apply."
    );
  } else {
    feedback.push(
      "Add a Load Balancer for connection pooling and keep-alive support. LBs add an extra hop but maintain warm connections to backends, avoiding fresh TCP+TLS handshakes (30-100ms overhead) on each request."
    );
  }

  // Low-latency data store choice (2 pts) — must be on a connected path
  const lowLatencyStore = presenceOf(ctx, "cache", "nosql-db");
  if (lowLatencyStore === "connected") {
    score += 2;
    passed.push("Using low-latency data stores (in-memory cache or NoSQL) for fast data access");
  } else if (lowLatencyStore === "placed") {
    feedback.push(
      "You placed a low-latency store (Cache/NoSQL) but it isn't connected to the request path. Connect it so your hot path actually benefits from fast reads."
    );
  } else {
    feedback.push(
      "Consider a lower-latency store on the hot path. ElastiCache serves reads in under a millisecond and DynamoDB in single-digit milliseconds, while a complex SQL join on RDS can take 50-100ms. Match the store to the access pattern."
    );
  }

  return { category: "Latency", score, maxScore: 20, feedback, passed };
}
