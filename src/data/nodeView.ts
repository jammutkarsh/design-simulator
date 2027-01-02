import type { ComponentNodeData } from "@/store/canvasStore";
import { resolveComponentId } from "@/data/conceptMap";
import {
  defaultConfig,
  deriveCapacity,
  SERVICE_CONFIG,
  type DerivedCapacity,
} from "@/data/serviceConfig";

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
 * Effective per-node capacity for simulation: the capacity a node actually
 * runs with, sanitized, times replicas.
 *
 * Catalog services derive capacity from their resolved config — the same
 * number the panel shows — so a stale snapshot field can never desync the
 * simulator from what the user configured. Custom components have no schema:
 * their snapshot figure IS the user's own number. The single clamp
 * implementation shared by the steady-state and ticked engines.
 */
export function runtimeCapacity(data: ComponentNodeData): number {
  const view = viewOf(data);
  const q = SERVICE_CONFIG[view.resolvedId]
    ? view.capacity.maxQPS
    : sanitizeMaxQPS(data.maxQPS);
  return sanitizeMaxQPS(q) * sanitizeReplicas(data.replicas);
}
