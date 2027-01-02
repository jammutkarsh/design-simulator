import type { Problem } from "@/types/problem";
import { useCustomProblemsStore } from "@/store/customProblemsStore";
import problemsData from "./content/problems.json";

/**
 * The interview question catalog — source of truth is `content/problems.json`
 * (including every problem's reference solution). This file only re-exports
 * the JSON with the static types and keeps the helpers.
 */
export const PROBLEMS: Problem[] = problemsData as Problem[];

/** Difficulty ordering for UI sorting: Easy first, then Medium, then Hard. */
export const DIFFICULTY_ORDER: Record<Problem["difficulty"], number> = {
  Easy: 0,
  Medium: 1,
  Hard: 2,
};

/**
 * Problems ordered by level, then alphabetically within a level. The file
 * order is curated per topic, not per learner — lists should be navigable.
 */
export function sortedProblems(problems: Problem[]): Problem[] {
  return [...problems].sort(
    (a, b) =>
      DIFFICULTY_ORDER[a.difficulty] - DIFFICULTY_ORDER[b.difficulty] ||
      a.title.localeCompare(b.title),
  );
}

export function getProblemById(id: string): Problem | undefined {
  // Check predefined problems first
  const predefined = PROBLEMS.find((p) => p.id === id);
  if (predefined) return predefined;

  // Check custom problems
  if (id.startsWith("custom-")) {
    const custom = useCustomProblemsStore
      .getState()
      .problems.find((p) => p.id === id);
    if (custom) {
      // Return a Problem-compatible shape (no hints or reference solution)
      return {
        id: custom.id,
        title: custom.title,
        difficulty: custom.difficulty,
        description: custom.description,
        requirements: custom.requirements,
        constraints: custom.constraints,
        hints: [],
        referenceSolution: { nodes: [], edges: [] },
        tags: custom.tags,
      };
    }
  }

  return undefined;
}
