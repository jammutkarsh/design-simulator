import { describe, it, expect } from "vitest";
import { getConceptByComponentId } from "@/data/conceptLibrary";

describe("getConceptByComponentId", () => {
  it("resolves a catalog id through the concept bridge", () => {
    // The regression: a raw-id lookup returned undefined for every AWS node,
    // so the Learn section silently never rendered.
    expect(getConceptByComponentId("cloudfront")?.componentId).toBe("cdn");
    expect(getConceptByComponentId("route53")?.componentId).toBe("dns");
    expect(getConceptByComponentId("elasticache")?.componentId).toBe("cache");
  });

  it("resolves a generic concept id unchanged", () => {
    expect(getConceptByComponentId("cdn")?.componentId).toBe("cdn");
  });

  it("returns undefined for an unknown id", () => {
    expect(getConceptByComponentId("not-a-thing")).toBeUndefined();
  });
});
