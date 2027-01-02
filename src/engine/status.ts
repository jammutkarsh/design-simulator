import type { NodeStatus } from "@/types/simulation";
import { UTILIZATION_CRITICAL, UTILIZATION_WARNING } from "./constants";

/**
 * What a utilization figure means, and how it renders.
 *
 * The warning/critical thresholds used to be re-hardcoded in two UI modules,
 * and a status→color map duplicated what the engine already derived — tuning
 * a constant no longer moved the canvas. Everything reads the engine's
 * derivation through this module now.
 */

/** The engine's derivation of a node's health from its utilization. */
export function statusOf(utilization: number): NodeStatus {
  if (utilization > UTILIZATION_CRITICAL) return "critical";
  if (utilization > UTILIZATION_WARNING) return "warning";
  return "healthy";
}

/** Status dot colour per NodeStatus (idle is assigned by the engine, not derived). */
export const STATUS_DOT: Record<NodeStatus, string> = {
  healthy: "bg-emerald-500",
  warning: "bg-amber-500",
  critical: "bg-rose-500",
  idle: "bg-zinc-600",
};

export interface UtilizationStyle {
  /** Fill colour for bars. */
  bar: string;
  /** Text colour for percentages. */
  text: string;
}

const UTILIZATION_STYLE: Record<Exclude<NodeStatus, "idle">, UtilizationStyle> = {
  healthy: { bar: "bg-emerald-500", text: "text-emerald-400" },
  warning: { bar: "bg-amber-500", text: "text-amber-400" },
  critical: { bar: "bg-rose-500", text: "text-rose-400" },
};

/** Bar and text colours for a utilization figure, per the engine's thresholds. */
export function utilizationStyle(utilization: number): UtilizationStyle {
  const status = statusOf(utilization);
  return UTILIZATION_STYLE[status === "idle" ? "healthy" : status];
}
