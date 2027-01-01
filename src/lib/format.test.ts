import { describe, it, expect } from "vitest";
import { formatQPS } from "@/lib/utils";

describe("formatQPS", () => {
  it("never prints 1000k for a million", () => {
    expect(formatQPS(1_000_000)).toBe("1M");
    expect(formatQPS(1_600_000)).toBe("1.6M");
  });

  it("uses k only below a million", () => {
    expect(formatQPS(999)).toBe("999");
    expect(formatQPS(1_000)).toBe("1k");
    expect(formatQPS(250_000)).toBe("250k");
  });

  it("handles billions and infinity", () => {
    expect(formatQPS(1_000_000_000)).toBe("1B");
    expect(formatQPS(Infinity)).toBe("∞");
  });
});
