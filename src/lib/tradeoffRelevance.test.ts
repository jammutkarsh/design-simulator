import { describe, it, expect } from "vitest";
import { TRADEOFF_CARDS } from "@/data/tradeoffCards";
import { relevantTradeoffs } from "@/lib/tradeoffRelevance";
import { CONCEPT_DEFAULT, PATTERN_CONCEPTS } from "@/data/conceptMap";

describe("trade-off data", () => {
  it("every card declares what makes it relevant", () => {
    for (const card of TRADEOFF_CARDS) {
      expect(card.relevantTo.length, card.id).toBeGreaterThan(0);
    }
  });

  it("every relevance role is a valid concept", () => {
    const valid = new Set<string>([...Object.keys(CONCEPT_DEFAULT), ...PATTERN_CONCEPTS]);
    for (const card of TRADEOFF_CARDS) {
      for (const concept of card.relevantTo) {
        expect(valid.has(concept), `${card.id} / ${concept}`).toBe(true);
      }
    }
  });
});

describe("relevantTradeoffs", () => {
  it("surfaces cards triggered by the design's components and names them", () => {
    const result = relevantTradeoffs(TRADEOFF_CARDS, [
      { componentId: "elasticache", label: "ElastiCache" },
      { componentId: "dynamodb", label: "DynamoDB" },
    ]);
    const ids = result.map((r) => r.card.id);

    expect(ids).toContain("cache-aside-vs-write-through");
    expect(ids).toContain("sql-vs-nosql");
    expect(ids).toContain("strong-vs-eventual");

    const cacheCard = result.find((r) => r.card.id === "cache-aside-vs-write-through")!;
    expect(cacheCard.triggers).toEqual(["ElastiCache"]);

    const sqlCard = result.find((r) => r.card.id === "sql-vs-nosql")!;
    expect(sqlCard.triggers).toEqual(["DynamoDB"]);
  });

  it("matches by architectural role — Aurora counts as a SQL database", () => {
    const result = relevantTradeoffs(TRADEOFF_CARDS, [
      { componentId: "aurora", label: "Aurora" },
    ]);
    expect(result.map((r) => r.card.id)).toContain("sql-vs-nosql");
  });

  it("load balancer + compute trigger scaling and multi-region cards", () => {
    const result = relevantTradeoffs(TRADEOFF_CARDS, [
      { componentId: "alb", label: "ALB" },
      { componentId: "ec2", label: "EC2" },
    ]);
    const ids = result.map((r) => r.card.id);
    expect(ids).toContain("vertical-vs-horizontal");
    expect(ids).toContain("active-active-vs-active-passive");
  });

  it("returns nothing for an empty design", () => {
    expect(relevantTradeoffs(TRADEOFF_CARDS, [])).toEqual([]);
  });

  it("ignores unknown component ids without crashing", () => {
    const result = relevantTradeoffs(TRADEOFF_CARDS, [
      { componentId: "not-a-real-service", label: "Mystery" },
    ]);
    expect(result).toEqual([]);
  });
});
