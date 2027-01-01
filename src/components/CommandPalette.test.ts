import { describe, it, expect } from "vitest";
import { fuzzy, scoreMatch } from "@/components/CommandPalette";

describe("fuzzy matching", () => {
  it("does NOT match short queries mid-word — dns must not match coordination service", () => {
    expect(fuzzy("dns", "coordination service")).toBe(false);
    expect(scoreMatch("dns", "coordination service")).toBe(-1);
  });

  it("still forgives typos when the match starts at a word boundary", () => {
    // "elasticch" is "elasticache" missing an 'a' — a plausible typo that is
    // a true subsequence, so it must match; "elastcash" would not.
    expect(fuzzy("elasticch", "elasticache")).toBe(true);
    expect(scoreMatch("elasticch", "elasticache")).toBeGreaterThan(0);
    expect(fuzzy("elastcash", "elasticache")).toBe(false);
  });

  it("matches across words when it begins at a word start", () => {
    expect(fuzzy("load balan", "load balancer")).toBe(true);
  });

  it("finds real substring matches with higher scores than fuzzy", () => {
    const substring = scoreMatch("dns", "route 53 dns domain routing");
    expect(substring).toBeGreaterThan(0);
    expect(substring).toBeGreaterThan(scoreMatch("elasticch", "elasticache"));
  });

  it("still rejects when the query does not appear at all", () => {
    expect(scoreMatch("redis", "coordination service")).toBe(-1);
  });
});
