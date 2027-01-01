import { describe, it, expect } from "vitest";
import { SYSTEM_COMPONENTS } from "@/data/components";
import {
  SEARCH_ALIASES,
  componentMatchesQuery,
  componentSearchText,
} from "@/data/searchAliases";

const byId = (id: string) => SYSTEM_COMPONENTS.find((c) => c.id === id)!;

describe("search aliases", () => {
  it("finds Route 53 when the candidate types DNS", () => {
    expect(componentMatchesQuery(byId("route53"), "dns")).toBe(true);
  });

  it("finds ElastiCache for redis and in-memory terms", () => {
    expect(componentMatchesQuery(byId("elasticache"), "redis")).toBe(true);
    expect(componentMatchesQuery(byId("elasticache"), "in-memory")).toBe(true);
  });

  it("finds MSK for kafka and SQS for queue", () => {
    expect(componentMatchesQuery(byId("msk"), "kafka")).toBe(true);
    expect(componentMatchesQuery(byId("sqs"), "queue")).toBe(true);
  });

  it("finds OpenSearch for elasticsearch, Lambda for serverless", () => {
    expect(componentMatchesQuery(byId("opensearch"), "elasticsearch")).toBe(true);
    expect(componentMatchesQuery(byId("lambda"), "serverless")).toBe(true);
  });

  it("matches common product names without touching unrelated services", () => {
    expect(componentMatchesQuery(byId("cloudfront"), "cdn")).toBe(true);
    expect(componentMatchesQuery(byId("rds"), "postgres")).toBe(true);
    expect(componentMatchesQuery(byId("dynamodb"), "nosql")).toBe(true);
    expect(componentMatchesQuery(byId("route53"), "nosql")).toBe(false);
  });

  it("is case-insensitive and trims", () => {
    expect(componentMatchesQuery(byId("msk"), "  KAFKA ")).toBe(true);
  });

  it("matches partial words like the includes-search elsewhere", () => {
    expect(componentMatchesQuery(byId("elasticache"), "cach")).toBe(true);
  });

  it("every alias key resolves to a catalog entry", () => {
    const ids = new Set(SYSTEM_COMPONENTS.map((c) => c.id));
    for (const key of Object.keys(SEARCH_ALIASES)) {
      expect(ids.has(key), `alias key "${key}" is not a catalog id`).toBe(true);
    }
  });

  it("search text is lowercase and includes aliases", () => {
    const text = componentSearchText(byId("elasticache"));
    expect(text).toBe(text.toLowerCase());
    expect(text).toContain("redis");
    expect(text).toContain("elasticache");
  });
});
