import type { Edge, Node } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { NodeMetrics, NodeStatus, SimulationConfig } from "@/types/simulation";
import { runTickedSimulation, type TickResult } from "@/engine/ticks";

/**
 * The analysis run: simulate a design and hand the caller everything it needs
 * to paint the canvas and feed scoring.
 *
 * "Run a simulation and show it" used to be orchestrated inside a React
 * callback — filter text nodes, run the ticked engine, hand-map metrics into
 * node runtime fields, store the result — with the same mapping duplicated for
 * the timeline scrubber, and scoring reading those runtime fields back off
 * node data as a hidden third input. This module is the pure core of that
 * pipeline; the UI only wires its results into stores.
 */

export function componentNodesOf(nodes: Node[]): Node<ComponentNodeData>[] {
  return nodes.filter((n) => n.type !== "text") as Node<ComponentNodeData>[];
}

/** Runtime fields a simulation result paints onto canvas nodes. */
export interface AppliedMetrics {
  utilization: number;
  status: NodeStatus;
  isBottleneck: boolean;
  /** Satisfies canvasStore's Partial<ComponentNodeData> update type. */
  [key: string]: unknown;
}

/**
 * Map a metrics table to the runtime fields the canvas renders. The one
 * mapping shared by the simulate flow and the timeline scrubber — previously
 * two hand-synced copies in the UI.
 */
export function metricsToUpdates(
  nodeMetrics: Map<string, NodeMetrics>,
): Map<string, AppliedMetrics> {
  const updates = new Map<string, AppliedMetrics>();
  for (const [nodeId, m] of nodeMetrics) {
    updates.set(nodeId, {
      utilization: m.utilization,
      status: m.status,
      isBottleneck: m.isBottleneck,
    });
  }
  return updates;
}

/** Node label per node id, joined once for every consumer of a metrics table. */
export function nodeLabels(nodes: Node[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const node of nodes) {
    labels.set(node.id, String((node.data as { label?: unknown })?.label ?? node.id));
  }
  return labels;
}

/**
 * Run the ticked simulation over the design's component nodes.
 *
 * The ticked engine is the single implementation of the run; "steady"
 * converges to the snapshot engine's answer (check-catalog and the tick tests
 * assert the oracle), so scoring and cost keep reading the same numbers.
 */
export function analyze(
  nodes: Node[],
  edges: Edge[],
  config: SimulationConfig,
): TickResult {
  return runTickedSimulation(componentNodesOf(nodes), edges, config.requestsPerSec, {
    scenario: config.scenario,
    readRatio: config.readRatio,
    autoscaling: config.autoscaling,
    retryRate: config.retryRate,
  });
}
