import type { TradeoffCard } from "@/data/tradeoffCards";
import { rolesOf } from "@/scoring/concepts";

export interface RelevantTradeoff {
  card: TradeoffCard;
  /** Labels of the design's components that triggered this card. */
  triggers: string[];
}

/**
 * Which reference cards are relevant to a design, and which of the design's
 * components make them so. Matching is by architectural role (rolesOf), so
 * ElastiCache counts as a cache and MSK as both queue and pub/sub.
 */
export function relevantTradeoffs(
  cards: TradeoffCard[],
  components: Array<{ componentId: string; label: string }>,
): RelevantTradeoff[] {
  if (components.length === 0) return [];

  const result: RelevantTradeoff[] = [];
  for (const card of cards) {
    const triggers = new Set<string>();
    for (const c of components) {
      const roles = rolesOf(c.componentId);
      if (roles.size === 0) continue;
      if (card.relevantTo.some((concept) => roles.has(concept))) {
        triggers.add(c.label);
      }
    }
    if (triggers.size > 0) {
      result.push({ card, triggers: [...triggers] });
    }
  }
  return result;
}
