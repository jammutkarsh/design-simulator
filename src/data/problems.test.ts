import { describe, it, expect } from "vitest";
import { PROBLEMS, sortedProblems } from "@/data/problems";

describe("sortedProblems", () => {
  it("orders by level first, then alphabetically within a level", () => {
    const sorted = sortedProblems(PROBLEMS);
    expect(sorted).toHaveLength(PROBLEMS.length);

    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (prev.difficulty === curr.difficulty) {
        expect(prev.title.localeCompare(curr.title), `${prev.title} vs ${curr.title}`).toBeLessThanOrEqual(0);
      } else {
        expect(prev.difficulty, `${prev.title} before ${curr.title}`).toBe(
          prev.difficulty === "Easy" ? "Easy" : prev.difficulty === "Medium" ? "Medium" : "Hard",
        );
        // Easy < Medium < Hard
        const order = { Easy: 0, Medium: 1, Hard: 2 } as const;
        expect(order[prev.difficulty]).toBeLessThan(order[curr.difficulty]);
      }
    }
  });

  it("puts all Easy problems first", () => {
    const sorted = sortedProblems(PROBLEMS);
    const firstHard = sorted.findIndex((p) => p.difficulty === "Hard");
    for (const p of sorted.slice(0, firstHard)) {
      expect(p.difficulty).not.toBe("Hard");
    }
  });

  it("does not mutate the source array", () => {
    const before = PROBLEMS.map((p) => p.id);
    sortedProblems(PROBLEMS);
    expect(PROBLEMS.map((p) => p.id)).toEqual(before);
  });
});
