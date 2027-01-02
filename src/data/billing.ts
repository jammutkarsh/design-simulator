import type { Node } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import type { NodeMetrics } from "@/types/simulation";
import type { CostLine } from "@/types/cost";
import type { NodeView } from "@/data/nodeView";
import { PRICING } from "@/data/pricing";
import { MANUAL_PRICES } from "@/data/manualPricing";

/**
 * Per-service billing, as data beside the config schema.
 *
 * Per-service pricing used to live in a hand-maintained switch inside the
 * estimate assembly, with knowledge that belongs in data drifting quietly:
 * the average-load factor was applied to Lambda but not DynamoDB on-demand,
 * EFS hardcoded its storage rate outside the generated pricing file, and the
 * free-services list had to mirror the catalog by hand. Each service's billing
 * now lives beside itself; estimateCost walks this table instead of switching
 * on ids, and check-catalog asserts the keys exist in the catalog.
 */

export const HOURS_PER_MONTH = 730;
export const SECONDS_PER_MONTH = HOURS_PER_MONTH * 3600;
const BYTES_PER_GB = 1024 ** 3;

export interface BillingContext {
  node: Node<ComponentNodeData>;
  /** Resolved id + merged config, from the node-view reader. */
  view: NodeView;
  /** Metrics when a simulation has run; request/transfer lines need them. */
  metrics: NodeMetrics | undefined;
  /** Assumed average load as a share of the simulated peak, 0..1. */
  avgLoadFactor: number;
  replicas: number;
}

/** Requests per month implied by a node's delivered traffic, scaled by the
 * assumed average-load factor (peak QPS does not run 24/7 in reality). */
export function requestsPerMonth(m: NodeMetrics, avgLoadFactor: number): number {
  return m.incomingQPS * SECONDS_PER_MONTH * avgLoadFactor;
}

/** Egress GB per month from delivered traffic and the node's declared payload size. */
export function transferGB(m: NodeMetrics, payloadKB: number, avgLoadFactor: number): number {
  return (m.incomingQPS * payloadKB * 1024 * SECONDS_PER_MONTH * avgLoadFactor) / BYTES_PER_GB;
}

/**
 * API Gateway bills per request; at this QPS an ALB costs orders of magnitude
 * less for the same routing. The cost rubric's "pricey service" threshold.
 */
export const API_GATEWAY_BULK_QPS = 20000;

type LineBuilder = (ctx: BillingContext) => CostLine[];

export const SERVICE_BILLING: Record<string, LineBuilder> = {
  dynamodb(ctx) {
    const c = ctx.view.config;
    const m = ctx.metrics;
    if (c.mode === "provisioned") {
      const units = Number(c.capacityUnits ?? 0);
      // Split the configured units evenly between reads and writes.
      return [
        {
          nodeId: ctx.node.id,
          label: ctx.node.data.label ?? "dynamodb",
          dimension: "provisioned",
          monthly:
            (units / 2) * (PRICING.dynamodb.readUnitHour ?? 0) * HOURS_PER_MONTH +
            (units / 2) * (PRICING.dynamodb.writeUnitHour ?? 0) * HOURS_PER_MONTH,
          detail: `${units.toLocaleString()} provisioned capacity units`,
        },
      ];
    }
    if (!m) return [];
    // On-demand billing is a request line, so the average-load factor applies
    // exactly as it does to Lambda and S3 requests.
    const reads = m.incomingReads * SECONDS_PER_MONTH * ctx.avgLoadFactor;
    const writes = m.incomingWrites * SECONDS_PER_MONTH * ctx.avgLoadFactor;
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "dynamodb",
        dimension: "requests",
        monthly:
          reads * (PRICING.dynamodb.onDemandRead ?? 0) +
          writes * (PRICING.dynamodb.onDemandWrite ?? 0),
        detail: `on-demand: ${(reads / 1e6).toFixed(1)}M reads, ${(writes / 1e6).toFixed(1)}M writes`,
      },
    ];
  },

  kinesis(ctx) {
    const shards = Number(ctx.view.config.shards ?? 0);
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "kinesis",
        dimension: "provisioned",
        monthly: shards * (PRICING.kinesis.shardHour ?? 0) * HOURS_PER_MONTH,
        detail: `${shards} shards`,
      },
    ];
  },

  lambda(ctx) {
    const m = ctx.metrics;
    if (!m) return [];
    const c = ctx.view.config;
    const reqs = requestsPerMonth(m, ctx.avgLoadFactor);
    const memGB = Number(c.memory ?? 1024) / 1024;
    // 50ms average duration, the same assumption the capacity model makes.
    const gbSeconds = reqs * memGB * 0.05;
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "lambda",
        dimension: "requests",
        monthly: reqs * (PRICING.lambda.perRequest ?? 0) + gbSeconds * (PRICING.lambda.gbSecond ?? 0),
        detail: `${(reqs / 1e6).toFixed(1)}M invocations at ${c.memory} MB`,
      },
    ];
  },

  s3(ctx) {
    const c = ctx.view.config;
    const m = ctx.metrics;
    const lines: CostLine[] = [];
    const gb = Number(c.storageGB ?? 0);
    const cls = String(c.storageClass ?? "standard") as keyof typeof PRICING.s3.storageGBMonth;
    const rate = PRICING.s3.storageGBMonth[cls] ?? PRICING.s3.storageGBMonth.standard ?? 0;
    lines.push({
      nodeId: ctx.node.id,
      label: ctx.node.data.label ?? "s3",
      dimension: "storage",
      monthly: gb * rate,
      detail: `${gb.toLocaleString()} GB ${cls} @ $${rate}/GB-mo`,
    });
    if (m) {
      const reqs = requestsPerMonth(m, ctx.avgLoadFactor);
      lines.push({
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "s3",
        dimension: "requests",
        monthly: (reqs / 1000) * (PRICING.s3.getPer1000 ?? 0),
        detail: `${(reqs / 1e6).toFixed(1)}M requests`,
      });
    }
    return lines;
  },

  redshift(ctx) {
    const nodeType = String(ctx.view.config.nodeType ?? "ra3.large");
    const hourly = (PRICING.redshift.nodeHourly as Record<string, number | null>)[nodeType] ?? 0;
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "redshift",
        dimension: "instances",
        monthly: hourly * ctx.replicas * HOURS_PER_MONTH,
        detail: `${ctx.replicas} x ${nodeType} @ $${hourly}/hr`,
      },
    ];
  },

  athena(ctx) {
    const tb = Number(ctx.view.config.tbScannedPerMonth ?? 0);
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "athena",
        dimension: "requests",
        monthly: tb * (PRICING.athena.perTBScanned ?? 0),
        detail: `${tb.toLocaleString()} TB scanned @ $${PRICING.athena.perTBScanned}/TB`,
      },
    ];
  },

  glue(ctx) {
    const dpu = Number(ctx.view.config.dpuHoursPerMonth ?? 0);
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "glue",
        dimension: "provisioned",
        monthly: dpu * (PRICING.glue.perDPUHour ?? 0),
        detail: `${dpu.toLocaleString()} DPU-hours @ $${PRICING.glue.perDPUHour}/DPU-h`,
      },
    ];
  },

  efs(ctx) {
    const gb = Number(ctx.view.config.storageGB ?? 0);
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "efs",
        dimension: "storage",
        monthly: gb * MANUAL_PRICES.efs.storageGBMonth,
        detail: `${gb.toLocaleString()} GB @ $${MANUAL_PRICES.efs.storageGBMonth}/GB-mo`,
      },
    ];
  },

  "api-gateway"(ctx) {
    const m = ctx.metrics;
    if (!m) return [];
    const c = ctx.view.config;
    const reqs = requestsPerMonth(m, ctx.avgLoadFactor);
    const rate =
      c.apiType === "http"
        ? (PRICING.apiGateway.httpPerRequest ?? 0)
        : (PRICING.apiGateway.restPerRequest ?? 0);
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "api-gateway",
        dimension: "requests",
        monthly: reqs * rate,
        detail: `${(reqs / 1e6).toFixed(1)}M ${String(c.apiType).toUpperCase()} requests`,
      },
    ];
  },

  cloudfront(ctx) {
    const m = ctx.metrics;
    if (!m) return [];
    const c = ctx.view.config;
    const reqs = requestsPerMonth(m, ctx.avgLoadFactor);
    const gb = transferGB(m, Number(c.payloadKB ?? 0), ctx.avgLoadFactor);
    return [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "cloudfront",
        dimension: "transfer",
        monthly:
          gb * (PRICING.cloudfront.egressGB ?? 0) + reqs * (PRICING.cloudfront.perRequestHttps ?? 0),
        detail: `${(reqs / 1e9).toFixed(1)}B requests · ${gb.toFixed(0)} GB egress @ $${PRICING.cloudfront.egressGB}/GB`,
      },
    ];
  },

  "nat-gateway"(ctx) {
    const m = ctx.metrics;
    const c = ctx.view.config;
    const lines: CostLine[] = [
      {
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "nat-gateway",
        dimension: "instances",
        monthly: PRICING.natGateway.hourly * HOURS_PER_MONTH,
        detail: `$${PRICING.natGateway.hourly}/hr`,
      },
    ];
    if (m) {
      const gb = transferGB(m, Number(c.payloadKB ?? 0), ctx.avgLoadFactor);
      lines.push({
        nodeId: ctx.node.id,
        label: ctx.node.data.label ?? "nat-gateway",
        dimension: "transfer",
        monthly: gb * PRICING.natGateway.perGB,
        detail: `${gb.toFixed(0)} GB processed @ $${PRICING.natGateway.perGB}/GB`,
      });
    }
    return lines;
  },
};
