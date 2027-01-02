import type { Node, Edge } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { CategoryScore, ScoringGraph } from "@/types/scoring";
import type { NodeMetrics } from "@/types/simulation";
import { nodeIs, ruleContext } from "@/scoring/concepts";
import { SERVICE_CONFIG } from "@/data/serviceConfig";
import { resolveComponentId } from "@/data/conceptMap";
import { countsAsStorage } from "@/data/semantics";
import { API_GATEWAY_BULK_QPS } from "@/data/billing";

// Point budget (max 20): capacity matched to load 3 + no per-request billing on
// bulk traffic 2 + storage count 3 + cache savings 3 + no disconnected nodes 3 +
// CDN 3 + queue 3 = 20
export function scoreCost(
  nodes: Node<ComponentNodeData>[],
  edges: Edge[],
  graph: ScoringGraph,
  /** Metrics from the run being scored; the capacity check reads these, not node data. */
  metrics?: Map<string, NodeMetrics> | null
): CategoryScore {
  const feedback: string[] = [];
  const passed: string[] = [];
  let score = 0;

  // NOTE: presence runs on ARCHITECTURAL ROLES, not raw ids. Matching on raw
  // ids is what silently broke scoring when the catalog moved to AWS names —
  // every check for "cache"/"nosql-db" returned false and the reference
  // solutions fell to 27/100. rolesOf() maps a service to its concept plus
  // everything it satisfies, so Aurora counts as a SQL database.
  const ctx = ruleContext(nodes, graph);
  const { connectedNodes, connectedIds, placedIds } = ctx;

  // Capacity matched to load (3 pts).
  //
  // This used to award points for having between 3 and 25 components, which is
  // a proxy for cost rather than cost. Now that the simulator reports per-node
  // utilization, we can measure the actual waste: capacity you provisioned and
  // are not using. Absolute dollars would not work here — a URL shortener and a
  // video platform have wildly different legitimate budgets — but utilization
  // is comparable across every problem.
  //
  // Utilization comes from the metrics passed in with the score, falling back
  // to runtime fields on node data for callers that score a previously
  // simulated canvas without threading the metrics through.
  const utilizationOf = (n: Node<ComponentNodeData>): number | undefined => {
    const m = metrics?.get(n.id);
    if (typeof m?.utilization === "number") return m.utilization;
    return n.data.utilization as number | undefined;
  };
  const simulated = connectedNodes.filter((n) => typeof utilizationOf(n) === "number");
  const idleExpensive = connectedNodes.filter((n) => {
    const u = utilizationOf(n);
    return typeof u === "number" && u > 0 && u < 0.1 && (Number(n.data.replicas) || 1) > 1;
  });
  // "Right-size it" is only actionable when the node has a knob to turn: a
  // sizing config (instance type, capacity units…) or reducible replicas.
  // Pattern nodes like the ID Generator have a fixed capacity by design —
  // nagging about them is noise, not coaching.
  const hasSizingKnobs = (n: Node<ComponentNodeData>) => {
    const spec = SERVICE_CONFIG[resolveComponentId(String(n.data.componentId))];
    return (spec?.params.length ?? 0) > 0 || (Number(n.data.replicas) || 1) > 1;
  };
  const overSized = connectedNodes.filter((n) => {
    const u = utilizationOf(n);
    return typeof u === "number" && u > 0 && u < 0.05 && hasSizingKnobs(n);
  });

  if (simulated.length === 0) {
    // No simulation yet — fall back to the structural sanity check.
    if (nodes.length >= 3 && nodes.length <= 25) {
      score += 3;
      passed.push(
        "Reasonable component count (" + nodes.length + "). Run a simulation to score capacity against real utilization.",
      );
    } else if (nodes.length < 3) {
      score += 1;
      feedback.push(
        "Only " + nodes.length + " component(s) — under-provisioned for any real workload. A minimal production system needs at least DNS → Load Balancer → App Server → Database.",
      );
    } else {
      feedback.push(
        nodes.length + " components is likely over-engineered. Every component carries hosting, monitoring, and on-call cost.",
      );
    }
  } else if (overSized.length === 0 && idleExpensive.length === 0) {
    score += 3;
    passed.push("Capacity is matched to load — no component is sitting far below its provisioned ceiling");
  } else {
    const worst = [...overSized, ...idleExpensive][0];
    score += 1;
    feedback.push(
      "You are paying for capacity you are not using: " +
        String(worst.data.label) +
        " is at " +
        Math.round((Number(utilizationOf(worst)) || 0) * 100) +
        "% utilization. Right-size it, or reduce the instance count — over-provisioning is the most common source of avoidable AWS spend.",
    );
  }

  // Expensive service where a cheaper one would do (2 pts).
  // API Gateway bills per request; at high traffic an ALB costs orders of
  // magnitude less for the same routing.
  const apiGwNodes = connectedNodes.filter((n) => nodeIs(n, "api-gateway"));
  // Delivered QPS from the metrics passed in with the score; the node-data
  // fallback covers callers that scored a previously simulated canvas.
  const deliveredQPSOf = (n: Node<ComponentNodeData>): number =>
    metrics?.get(n.id)?.incomingQPS ?? (n.data.incomingQPS as number | undefined) ?? 0;
  const pricey = apiGwNodes.find(
    (n) => deliveredQPSOf(n) > API_GATEWAY_BULK_QPS,
  );
  if (pricey) {
    feedback.push(
      "API Gateway is carrying " +
        Math.round(deliveredQPSOf(pricey) / 1000) +
        "k req/s. It bills per request, so at this volume it costs orders of magnitude more than an ALB doing the same routing. Keep API Gateway where you need its authorization, throttling, and transformation features; use an ALB for raw traffic.",
    );
  } else {
    score += 2;
    passed.push("No per-request-billed service is carrying bulk traffic");
  }

  // Appropriate storage choice (3 pts)
  // Databases moved to their own category when the catalog went AWS; counting
  // only "storage" would miss RDS and DynamoDB entirely.
  const storageNodes = nodes.filter((n) => countsAsStorage(String(n.data.componentId)));
  if (storageNodes.length >= 1 && storageNodes.length <= 5) {
    score += 3;
    passed.push("Appropriate number of storage components — each serves a distinct purpose");
  } else if (storageNodes.length === 0) {
    feedback.push(
      "No storage components in your design — where is data persisted? Every system needs at least one database. Without persistent storage, you lose all data on restart."
    );
  } else {
    feedback.push(
      "You have " + storageNodes.length + " storage components — consider consolidating. Each storage system requires backups, monitoring, and operational expertise. Use the minimum number of distinct stores that satisfy your access patterns."
    );
  }

  // Caching reduces DB load = cost savings (3 pts) — both must be on the request path
  const hasCache = connectedIds.has("cache");
  const hasDB = connectedIds.has("sql-db") || connectedIds.has("nosql-db");
  if (hasCache && hasDB) {
    score += 3;
    passed.push("ElastiCache absorbs reads that would otherwise hit the database — a cache node costs far less than the larger database instance those reads would require");
  } else if (hasDB && !hasCache) {
    if (placedIds.has("cache")) {
      feedback.push(
        "You placed a Cache but it isn't connected to the request path — it's costing money without absorbing any database load. Connect your App Servers to it."
      );
    } else {
      feedback.push(
        "Add ElastiCache to reduce database load and cost. Databases are among the most expensive components to scale, and a cache node handles reads that would otherwise force you onto a much larger RDS or Aurora instance. Set its hit rate in the properties panel and watch what still reaches the database."
      );
    }
  }
  // No cache or no DB = 0 points for this check (cache cost savings only apply when both exist)

  // No disconnected nodes (3 pts) — self-loops and edges to non-component
  // nodes (text annotations) don't count as being "connected"
  const nodeIds = new Set(nodes.map((n) => n.id));
  const attachedNodes = new Set<string>();
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    attachedNodes.add(edge.source);
    attachedNodes.add(edge.target);
  }
  const disconnected = nodes.filter((n) => !attachedNodes.has(n.id));
  if (disconnected.length === 0) {
    score += 3;
    passed.push("All components are connected — no wasted resources sitting idle");
  } else {
    feedback.push(
      `${disconnected.length} disconnected component(s) are not connected to anything — they're costing money without providing value. Either connect them to your architecture or remove them. Idle infrastructure is pure waste.`
    );
  }

  // CDN offloads origin traffic (3 pts)
  if (connectedIds.has("cdn")) {
    score += 3;
    passed.push("CDN offloads traffic from origin servers, reducing compute and bandwidth costs significantly");
  } else if (placedIds.has("cdn")) {
    feedback.push(
      "You placed a CDN but it isn't connected to the request path — it can't offload any origin traffic. Put it in front of your origin servers."
    );
  } else {
    feedback.push(
      "Add a CDN to offload static content delivery from your origin servers. CDN bandwidth costs $0.01-0.08/GB vs $0.09-0.12/GB for origin egress. For a media-heavy service serving 100TB/month, a CDN can save $4,000-8,000/month in bandwidth alone."
    );
  }

  // Async processing avoids over-provisioning compute (3 pts)
  if (connectedIds.has("message-queue")) {
    score += 3;
    passed.push("Message queue enables right-sizing compute — process background tasks at lower priority instead of provisioning for peak");
  } else if (placedIds.has("message-queue")) {
    feedback.push(
      "You placed a Message Queue but it isn't connected to the request path — no work is being offloaded to it. Connect a producer so it can absorb background tasks."
    );
  } else {
    feedback.push(
      "Add a Message Queue for background processing. Without async offloading, you must provision your App Servers for peak load including background tasks. With a queue, you can run cheaper, smaller worker instances that process tasks at their own pace."
    );
  }

  // Efficient architecture — not duplicating functionality (2 pts)
  // The old "duplicate networking" check (2 pts) is gone: API Gateway now
  // satisfies the rate-limiter role, so "has both" is no longer an overlap —
  // it is one service filling two jobs. Those 2 points moved to the
  // per-request-billing check above, which measures something real.


  return { category: "Cost Efficiency", score, maxScore: 20, feedback, passed };
}
