import type { Node } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { NodeMetrics } from "@/types/simulation";
import { INSTANCE_HOURLY, REGION_MULTIPLIER } from "@/data/pricing";
import { SERVICE_CONFIG } from "@/data/serviceConfig";
import { resolveComponentId } from "@/data/conceptMap";
import { isFreeService } from "@/data/semantics";
import { viewOf } from "@/data/nodeView";
import { HOURS_PER_MONTH, SERVICE_BILLING } from "@/data/billing";
import type { CostDimension, CostLine } from "@/types/cost";

export type { CostDimension, CostLine } from "@/types/cost";

export interface CostBreakdown {
  lines: CostLine[];
  monthlyTotal: number;
  regionMultiplier: number;
  /** True when request- and transfer-based lines are missing for want of a simulation. */
  needsSimulation: boolean;
  /** Services on the canvas we do not price at all. */
  unpriced: string[];
}

/**
 * Estimate the monthly bill for a design.
 *
 * On-demand pricing only — no Reserved Instances, Savings Plans, or free tier.
 * Instance and storage lines need only the design; request and transfer lines
 * need delivered QPS, so they are absent until a simulation has run. That is
 * reported via `needsSimulation` rather than quietly returning a smaller total.
 *
 * Per-service pricing lives in the billing table beside the config schema
 * (`data/billing.ts`); this assembly walks that table instead of switching on
 * ids, and owns only the generic instance-hours line.
 *
 * `avgLoadFactor` (0..1) prices request/transfer against an assumed average
 * load instead of the simulated peak: 1 = peak sustained 24/7, 0.2 = the
 * peak runs one fifth of the time. Instance hours are unaffected — a
 * provisioned box bills whether or not traffic arrives.
 */
export function estimateCost(
  nodes: Node<ComponentNodeData>[],
  metrics: Map<string, NodeMetrics> | null,
  region: string,
  avgLoadFactor = 1,
): CostBreakdown {
  const multiplier = REGION_MULTIPLIER[region] ?? 1;
  const lines: CostLine[] = [];
  const unpriced = new Set<string>();

  for (const node of nodes) {
    const id = resolveComponentId(node.data.componentId);
    const spec = SERVICE_CONFIG[id];
    const label = String(node.data.label ?? id);
    const view = viewOf(node.data);
    const c = view.config;
    const m = metrics?.get(node.id);
    const replicas = Math.max(1, Number(node.data.replicas) || 1);
    const push = (dimension: CostDimension, monthly: number, detail: string) => {
      if (monthly > 0) lines.push({ nodeId: node.id, label, dimension, monthly: monthly * multiplier, detail });
    };

    // --- Instance hours -------------------------------------------------
    const sizeParam = spec?.params.find((p) => p.kind === "instance");
    if (sizeParam) {
      const size = String(c[sizeParam.id]);
      const hourly = INSTANCE_HOURLY[size];
      if (hourly === undefined) {
        unpriced.add(`${label} (${size})`);
      } else {
        const multiAz = c.multiAz === true ? 2 : 1;
        const replicaCount = Number(c.readReplicas ?? 0);
        const units = replicas * multiAz + replicaCount;
        push(
          "instances",
          hourly * units * HOURS_PER_MONTH,
          `${units} x ${size} @ $${hourly}/hr` + (multiAz === 2 ? " (Multi-AZ)" : ""),
        );
      }
    }

    // --- Per-service specifics -----------------------------------------
    const billing = SERVICE_BILLING[id];
    if (billing) {
      for (const line of billing({ node, view, metrics: m, avgLoadFactor, replicas })) {
        push(line.dimension, line.monthly, line.detail);
      }
    } else if (!sizeParam && spec && !isFreeService(id)) {
      // Services with an instance line are priced; the rest we do not claim to price.
      unpriced.add(label);
    }
  }

  lines.sort((a, b) => b.monthly - a.monthly);
  return {
    lines,
    monthlyTotal: lines.reduce((s, l) => s + l.monthly, 0),
    regionMultiplier: multiplier,
    needsSimulation: metrics === null,
    unpriced: [...unpriced].sort((a, b) => a.localeCompare(b)),
  };
}
