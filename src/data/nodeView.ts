import type { ComponentNodeData } from "@/store/canvasStore";
import { resolveComponentId } from "@/data/conceptMap";
import { defaultConfig, deriveCapacity, type DerivedCapacity } from "@/data/serviceConfig";

/**
 * A node's effective identity and configuration, resolved once.
 *
 * Effective capacity used to be materialized five ways: the snapshot fields
 * on node data, the simulator's own defaults+config merge, a third merge in
 * the cost model, a fourth clamp in the tick engine, and a derivation in the
 * AI mentor that skipped the concept bridge — so a legacy concept id the
 * simulator saw was invisible to the mentor. Every consumer that needs "what
 * is this node and how is it configured" reads through here instead.
 */

export type NodeConfig = Record<string, string | number | boolean>;

export interface NodeView {
  /** Catalog id after the concept bridge (legacy generic ids resolve). */
  resolvedId: string;
  /** Schema defaults merged under whatever the node stored. */
  config: NodeConfig;
  /** Capacity derived from the resolved config. */
  capacity: DerivedCapacity;
}

export function viewOf(data: ComponentNodeData): NodeView {
  const resolvedId = resolveComponentId(data.componentId);
  const config = { ...defaultConfig(resolvedId), ...(data.config ?? {}) };
  return { resolvedId, config, capacity: deriveCapacity(resolvedId, config) };
}

/** Sanitize a raw maxQPS spec: finite positive number, otherwise 0. */
export function sanitizeMaxQPS(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Sanitize a raw replicas spec: integer >= 1 (NaN/negative/fractional inputs clamp to 1). */
export function sanitizeReplicas(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : 1;
  return Math.max(1, n);
}

/**
 * Effective per-node capacity: the snapshot figure times sanitized replicas.
 * The single clamp implementation shared by the steady-state and ticked
 * engines — a divergence here once meant the two engines disagreed on
 * whether a node was over capacity.
 */
export function effectiveCapacity(data: ComponentNodeData): number {
  return sanitizeMaxQPS(data.maxQPS) * sanitizeReplicas(data.replicas);
}
