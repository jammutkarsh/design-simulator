import { describe, it, expect } from "vitest";
import { scoreDesign } from "@/scoring/scorer";
import { testNode, testEdge } from "@/engine/testFixtures";

// These pin the raw-id -> roles() fixes: every check below returned false for
// all AWS services, silently docking real designs (DynamoDB "not a NoSQL DB",
// ALB "not a load balancer", DynamoDB replicas "not durable redundancy").
describe("AWS-role scoring regressions", () => {
  const passed = (nodes: ReturnType<typeof testNode>[], edges: ReturnType<typeof testEdge>[]) =>
    scoreDesign(nodes, edges).categories.flatMap((c) => c.passed);

  it("credits DynamoDB as a horizontally scalable database layer", () => {
    const result = passed(
      [testNode("lb", "alb"), testNode("app", "ec2"), testNode("db", "dynamodb")],
      [testEdge("lb", "app"), testEdge("app", "db")],
    );
    expect(result.join("\n")).toContain("Database layer supports read scaling");
  });

  it("credits ALB -> EC2 wiring as a proper load-balancer-to-compute connection", () => {
    const result = passed(
      [testNode("lb", "alb"), testNode("app", "ec2")],
      [testEdge("lb", "app")],
    );
    expect(result.join("\n")).toContain("Load balancer is properly connected to compute layer");
  });

  it("credits replicated DynamoDB as durable-store redundancy", () => {
    const result = passed(
      [testNode("app", "ec2"), testNode("db", "dynamodb", { replicas: 2 })],
      [testEdge("app", "db")],
    );
    expect(result.join("\n")).toContain("Database replication provides real redundancy");
  });

  it("counts DynamoDB toward polyglot persistence", () => {
    const result = passed(
      [testNode("app", "ec2"), testNode("db", "dynamodb"), testNode("blob", "s3")],
      [testEdge("app", "db"), testEdge("app", "blob")],
    );
    expect(result.join("\n")).toContain("Polyglot persistence");
  });

  it("counts CloudFront as an entry component for multi-path fan-out", () => {
    const result = passed(
      [testNode("cdn", "cloudfront"), testNode("a", "ec2"), testNode("b", "ec2")],
      [testEdge("cdn", "a"), testEdge("cdn", "b")],
    );
    expect(result.join("\n")).toContain("Redundant paths exist");
  });

  it("does not nag about right-sizing nodes that have no sizing knobs", () => {
    // The ID Generator pattern has a fixed capacity and a single instance —
    // "right-size it" is not actionable, so the cost rule must not name it.
    const gen = testNode("gen", "id-generator");
    const app = testNode("app", "ec2");
    const withUtil = (n: ReturnType<typeof testNode>, u: number) => ({
      ...n,
      data: { ...n.data, utilization: u, incomingQPS: 1000 },
    });
    const nodes = [
      withUtil(gen, 0.02),
      withUtil(app, 0.02),
      testNode("db", "dynamodb", { replicas: 2 }),
    ];
    const result = scoreDesign(nodes, [testEdge("app", "gen"), testEdge("app", "db")]);
    const cost = result.categories.find((c) => c.category === "Cost Efficiency")!;
    expect(cost.feedback.some((f) => f.includes("ID Generator"))).toBe(false);
    // The app server HAS sizing knobs — its over-provisioning is fair game.
    expect(cost.feedback.some((f) => f.includes("EC2"))).toBe(true);
  });
});
