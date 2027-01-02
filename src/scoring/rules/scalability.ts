import type { Node, Edge } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { CategoryScore, ScoringGraph } from "@/types/scoring";
import { presenceOf, rolesOf, ruleContext } from "@/scoring/concepts";
import { isComputeCategory, isLoadBalancer } from "@/data/semantics";

// Point budget (max 20): LB 3 + scalable compute 3 + cache 3 + queue 3 +
// DB scaling 3 + CDN 3 + LB->compute wiring 2 = 20
// ECS/EKS/Fargate live under "containers" — an app tier all the same.

export function scoreScalability(
  nodes: Node<ComponentNodeData>[],
   
  _edges: Edge[],
  graph: ScoringGraph
): CategoryScore {
  const feedback: string[] = [];
  const passed: string[] = [];
  let score = 0;

  const ctx = ruleContext(nodes, graph);
  const { connectedNodes } = ctx;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const hasLB = presenceOf(ctx, "load-balancer") === "connected";
  const hasCache = presenceOf(ctx, "cache") === "connected";
  const hasQueue = presenceOf(ctx, "message-queue") === "connected";
  const hasCDN = presenceOf(ctx, "cdn") === "connected";
  const hasScalableCompute = connectedNodes.some(
    (n) => isComputeCategory(String(n.data.componentId)) && n.data.scalable
  );
  const placedScalableCompute = nodes.some(
    (n) => isComputeCategory(String(n.data.componentId)) && n.data.scalable
  );
  // NoSQL databases scale horizontally out of the box (replicas=1 is fine);
  // SQL needs explicit read replicas to scale reads. Roles, not ids — the
  // raw-id check silently returned false for every AWS service.
  const isDBScalingNode = (n: Node<ComponentNodeData>) => {
    const roles = rolesOf(String(n.data.componentId));
    return roles.has("nosql-db") || (roles.has("sql-db") && (n.data.replicas || 1) > 1);
  };
  const hasDBScaling = connectedNodes.some(isDBScalingNode);
  const placedDBScaling = nodes.some(isDBScalingNode);

  // Check load balancer (3 pts)
  if (hasLB) {
    score += 3;
    passed.push("Load balancer distributes traffic across servers, enabling horizontal scaling");
  } else if (presenceOf(ctx, "load-balancer") === "placed") {
    feedback.push(
      "You placed a Load Balancer but it isn't connected to the request path. Wire traffic through it (entry → Load Balancer → App Servers) so it can actually distribute load."
    );
  } else {
    feedback.push(
      "Add a Load Balancer (e.g., AWS ALB, Nginx) to distribute traffic across multiple servers. Without one, a single server handles all requests and becomes a bottleneck — you can't scale horizontally."
    );
  }

  // Check horizontal scaling (3 pts)
  if (hasScalableCompute) {
    score += 3;
    passed.push("Horizontally scalable compute layer allows adding capacity on demand");
  } else if (placedScalableCompute) {
    feedback.push(
      "You placed scalable compute (e.g., App Server) but it isn't connected to the request path. Connect it behind your load balancer so it can serve traffic."
    );
  } else {
    feedback.push(
      "Add stateless App Servers that can scale horizontally behind the load balancer. Stateless servers let you spin up new instances in seconds during traffic spikes, handling 10x load by simply adding more machines."
    );
  }

  // Check caching (3 pts)
  if (hasCache) {
    score += 3;
    passed.push("ElastiCache absorbs read traffic and reduces backend load");
  } else if (presenceOf(ctx, "cache") === "placed") {
    feedback.push(
      "You placed a Cache but it isn't connected to the request path. Connect your App Servers to it so reads can actually be absorbed by the cache."
    );
  } else {
    feedback.push(
      "Add ElastiCache between your application tier and the database. For read-heavy workloads this removes most read traffic from the database — the hit rate you configure decides exactly how much."
    );
  }

  // Check async processing (3 pts)
  if (hasQueue) {
    score += 3;
    passed.push("Message queue enables async processing and absorbs traffic spikes");
  } else if (presenceOf(ctx, "message-queue") === "placed") {
    feedback.push(
      "You placed a Message Queue but it isn't connected to the request path. Connect a producer (e.g., App Server) to it so heavy work can actually be offloaded."
    );
  } else {
    feedback.push(
      "Add SQS for asynchronous processing. Queues decouple producers from consumers, letting you buffer spikes and run heavy work (email, transcoding, analytics) in the background without blocking user requests. Remember the consumer: SQS delivers to Lambda or ECS, which does the write."
    );
  }

  // Check DB read scaling (3 pts)
  if (hasDBScaling) {
    score += 3;
    passed.push("Database layer supports read scaling via NoSQL or read replicas");
  } else if (placedDBScaling) {
    feedback.push(
      "You have a scalable database (NoSQL or replicated SQL) but it isn't connected to the request path. Connect your App Servers to it so queries actually reach it."
    );
  } else {
    feedback.push(
      "Scale your database layer — use a NoSQL database (DynamoDB, Cassandra) for automatic horizontal scaling, or add SQL read replicas to distribute query load. A single SQL primary becomes a bottleneck beyond ~10K QPS."
    );
  }

  // Check CDN for static content offloading (3 pts)
  if (hasCDN) {
    score += 3;
    passed.push("CDN offloads static content delivery from origin servers");
  } else if (presenceOf(ctx, "cdn") === "placed") {
    feedback.push(
      "You placed a CDN but it isn't connected to the request path. Put it in front of your origin (e.g., DNS → CDN → Load Balancer) so static content is actually served from the edge."
    );
  } else {
    feedback.push(
      "Add a CDN (CloudFront, Cloudflare) to offload static content delivery from your origin servers. CDNs serve cached content from 200+ edge locations worldwide, reducing origin load by 60-80% and cutting latency for global users from 200ms+ to under 20ms."
    );
  }

  // Check LB→compute connectivity (2 pts)
  // True when the LB feeds a compute node directly, or feeds an API gateway /
  // rate limiter that itself reaches a compute node downstream.
  const reachesCompute = (startId: string): boolean => {
    const visited = new Set<string>([startId]);
    const queue: string[] = [startId];
    let head = 0;
    while (head < queue.length) {
      const id = queue[head++];
      for (const child of graph.adjacency.get(id) ?? []) {
        if (visited.has(child)) continue;
        visited.add(child);
        if (isComputeCategory(String(nodeMap.get(child)?.data.componentId))) return true;
        queue.push(child);
      }
    }
    return false;
  };

  let lbToCompute = false;
  if (hasLB && hasScalableCompute) {
    outer: for (const [sourceId, children] of graph.adjacency) {
      if (!isLoadBalancer(String(nodeMap.get(sourceId)?.data.componentId))) continue;
      for (const childId of children) {
        const target = nodeMap.get(childId);
        if (!target) continue;
        if (isComputeCategory(String(target.data.componentId))) {
          lbToCompute = true;
          break outer;
        }
        const targetRoles = rolesOf(String(target.data.componentId));
        if (
          (targetRoles.has("api-gateway") || targetRoles.has("rate-limiter")) &&
          reachesCompute(childId)
        ) {
          lbToCompute = true;
          break outer;
        }
      }
    }
  }
  if (lbToCompute) {
    score += 2;
    passed.push("Load balancer is properly connected to compute layer");
  } else if (hasLB && hasScalableCompute) {
    feedback.push(
      "Connect your Load Balancer to your App Servers (directly or via an API Gateway). Without this connection, the LB can't distribute traffic to your compute layer — it's like having a highway on-ramp that leads nowhere."
    );
  }

  return { category: "Scalability", score, maxScore: 20, feedback, passed };
}
