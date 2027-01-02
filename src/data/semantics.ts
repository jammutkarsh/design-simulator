import type { Concept } from "@/types/component";
import { rolesOf } from "@/scoring/concepts";
import { resolveComponentId } from "@/data/conceptMap";
import { SYSTEM_COMPONENTS } from "@/data/components";

/**
 * What a catalog entry IS, derived from its architectural roles and category.
 *
 * The same catalog facts — which services balance load, queue work, store data
 * durably, sit at the edge — used to be hand-copied id sets in the simulator,
 * the tick engine, the scoring rules, and the cost model. One of them already
 * rotted (LOAD_BALANCING_COMPONENTS listed the pre-AWS id "load-balancer" and
 * ALBs silently stopped splitting). These predicates derive from the catalog
 * the concept bridge already translates, and check-catalog pins their
 * extension, so a catalog edit that changes what "queue" means fails the build
 * instead of silently changing the tick model or the rubric.
 */

/** Roles that make a service buffer work rather than shed it. */
const QUEUE_ROLES: ReadonlySet<Concept> = new Set([
  "message-queue",
  "stream-processor",
  "pub-sub",
]);

/** Roles whose replicas constitute real data redundancy (a cache is not durable). */
const DURABLE_STORE_ROLES: ReadonlySet<Concept> = new Set([
  "sql-db",
  "nosql-db",
  "object-storage",
  "timeseries-db",
  "graph-db",
  "file-store",
]);

/** Roles that split (load-balance) traffic across children. */
const LOAD_BALANCER_ROLES: ReadonlySet<Concept> = new Set([
  "load-balancer",
  "api-gateway",
]);

/** Roles whose presence marks the design's edge — the availability rule's entry points. */
const EDGE_ROLES: ReadonlySet<Concept> = new Set([
  "load-balancer",
  "api-gateway",
  "cdn",
]);

/** Roles that stay up during the outage scenario — ingress the client reaches first. */
const OUTAGE_EXEMPT_ROLES: ReadonlySet<Concept> = new Set(["dns", "cdn", "load-balancer"]);

/** Roles that schedule work rather than carry it — the topology checker's "needs a consumer" question. */
const TASK_SCHEDULER_ROLES: ReadonlySet<Concept> = new Set(["task-scheduler"]);

/**
 * Roles that constitute a datastore in the topology rules: a queue or stream
 * wired straight into one of these must be flagged — a consumer does the write.
 */
const DATASTORE_TARGET_ROLES: ReadonlySet<Concept> = new Set([
  "nosql-db",
  "sql-db",
  "object-storage",
  "search",
  "timeseries-db",
  "sharded-counter",
  "notification-service",
  "task-scheduler",
  "graph-db",
  "data-warehouse",
  "geospatial-index",
]);

function anyRole(componentId: string, roles: ReadonlySet<Concept>): boolean {
  const r = rolesOf(componentId);
  for (const concept of roles) {
    if (r.has(concept)) return true;
  }
  return false;
}

function categoryOf(componentId: string): string | undefined {
  return SYSTEM_COMPONENTS.find((c) => c.id === resolveComponentId(componentId))?.category;
}

/** Categories a cache can plausibly sit in front of. */
const CACHEABLE_CATEGORIES: ReadonlySet<string> = new Set(["database", "storage", "analytics"]);

/** Categories that count as storage for the cost rule. */
const STORAGE_COUNT_CATEGORIES: ReadonlySet<string> = new Set(["storage", "database"]);

/** Categories whose services scale horizontally (scalability rule). */
const COMPUTE_CATEGORIES: ReadonlySet<string> = new Set(["compute", "containers"]);

/** Does this service divide traffic across its children (ALB, NLB, API Gateway)? */
export function isLoadBalancer(componentId: string): boolean {
  return anyRole(componentId, LOAD_BALANCER_ROLES);
}

/** Does this service buffer work instead of shedding it (SQS, Kinesis, MSK, EventBridge, SNS, …)? */
export function isQueue(componentId: string): boolean {
  return anyRole(componentId, QUEUE_ROLES);
}

/** Does this service hold the real copy of data (a cache is not durable)? */
export function isDurableStore(componentId: string): boolean {
  return anyRole(componentId, DURABLE_STORE_ROLES);
}

/** Does this service serve reads from memory (ElastiCache)? */
export function isCache(componentId: string): boolean {
  return rolesOf(componentId).has("cache");
}

/** Is this service part of the design's edge (load balancer, API gateway, CDN)? */
export function isEdgeService(componentId: string): boolean {
  return anyRole(componentId, EDGE_ROLES);
}

/**
 * Does this service keep serving during the outage scenario? DNS, CDN, and
 * load balancers are ingress the client reaches first; the outage hits
 * consumers. App-serving platforms (Amplify) are excluded despite a CDN role.
 */
export function isOutageExempt(componentId: string): boolean {
  const r = rolesOf(componentId);
  if (r.has("app-server")) return false;
  return anyRole(componentId, OUTAGE_EXEMPT_ROLES);
}

/** Does this service schedule work instead of carrying it (EventBridge Scheduler, Step Functions)? */
export function isTaskScheduler(componentId: string): boolean {
  return anyRole(componentId, TASK_SCHEDULER_ROLES);
}

/** Is this service a datastore in the topology rules' sense — a queue wired into it needs a consumer? */
export function countsAsDataStoreTarget(componentId: string): boolean {
  return anyRole(componentId, DATASTORE_TARGET_ROLES);
}

/** Can a cache plausibly sit in front of this service (datastore categories)? */
export function isCacheableTarget(componentId: string): boolean {
  return CACHEABLE_CATEGORIES.has(String(categoryOf(componentId)));
}

/** Does this service count as storage for the cost rule (database + storage)? */
export function countsAsStorage(componentId: string): boolean {
  return STORAGE_COUNT_CATEGORIES.has(String(categoryOf(componentId)));
}

/** Does this service live in a horizontally scalable compute category? */
export function isComputeCategory(componentId: string): boolean {
  return COMPUTE_CATEGORIES.has(String(categoryOf(componentId)));
}

/**
 * Services that genuinely cost nothing to have on a diagram — control-plane
 * and boundary constructs. Listing them explicitly keeps them out of the
 * "not priced" warning, which is reserved for real gaps in our data.
 *
 * Pricing is a fact of the catalog's data, not derivable from roles, so this
 * list lives here beside the other catalog semantics; check-catalog asserts
 * every id exists in the catalog.
 */
export const FREE_SERVICES: ReadonlySet<string> = new Set([
  "vpc", "iam", "privatelink", "cloud-map", "app-mesh", "appconfig",
  "route53", "waf", "cognito", "secrets-manager", "kms", "sns", "sqs",
  "eventbridge", "eventbridge-scheduler", "step-functions", "appsync",
  "cloudwatch", "xray", "alb", "nlb", "global-accelerator", "custom",
]);

export function isFreeService(componentId: string): boolean {
  return FREE_SERVICES.has(resolveComponentId(componentId));
}
