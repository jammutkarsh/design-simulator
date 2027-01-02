/**
 * Catalog invariant checker.
 *
 * Mechanizes the data conventions that CLAUDE.md otherwise enforces by
 * convention alone. Runs as part of `npm run build`, so a broken reference
 * fails the build instead of silently dropping a node on the canvas.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SYSTEM_COMPONENTS, COMPONENT_CATEGORIES } from "../src/data/components";
import { CONCEPT_DEFAULT, CONCEPTS, PATTERN_CONCEPTS, VENDOR_SERVICES, resolveComponentId } from "../src/data/conceptMap";
import type { Concept } from "../src/types/component";
import {
  AWS_REGIONS,
  UNAVAILABLE_REGIONS,
  UNKNOWN_AVAILABILITY,
} from "../src/data/regionAvailability";
import { PROBLEMS } from "../src/data/problems";
import { CONCEPT_LIBRARY } from "../src/data/conceptLibrary";
import { validateConnection, SERVICE_PORTS } from "../src/data/connectionRules";
import { SERVICE_CONFIG, deriveCapacity, defaultConfig } from "../src/data/serviceConfig";
import { INSTANCE_FAMILIES } from "../src/data/instanceFamilies";
import {
  FREE_SERVICES,
  countsAsDataStoreTarget,
  countsAsStorage,
  isCache,
  isCacheableTarget,
  isComputeCategory,
  isDurableStore,
  isEdgeService,
  isLoadBalancer,
  isOutageExempt,
  isQueue,
  isTaskScheduler,
} from "../src/data/semantics";
import { SERVICE_BILLING } from "../src/data/billing";
import { MANUAL_PRICES } from "../src/data/manualPricing";
import { INTERVIEW_DATA } from "../src/data/interviewData";

const root = process.cwd();
const errors: string[] = [];
const catalogIds = new Set(SYSTEM_COMPONENTS.map((c) => c.id));

// --- 1. Every componentId referenced by content must resolve ---
// learningPath.ts is deliberately NOT checked: its `concepts` are topic
// strings ("caching", "quadtree"), not component ids.
for (const [file, ids] of [
  ["problems.json", PROBLEMS.flatMap((p) => p.referenceSolution.nodes.map((n) => n.componentId))],
  ["conceptLibrary.ts", Object.values(CONCEPT_LIBRARY).map((c) => c.componentId)],
] as const) {
  for (const id of ids) {
    // Content speaks the generic vocabulary; the bridge translates it.
    const resolved = resolveComponentId(id);
    if (!catalogIds.has(resolved)) {
      const via = resolved === id ? "" : ` (via concept bridge -> "${resolved}")`;
      errors.push(`${file}: componentId "${id}"${via} does not resolve to a catalog entry`);
    }
  }
}

// --- 2. No reference solution may contain the same componentId twice ---
PROBLEMS.forEach((problem, i) => {
  // Compare RESOLVED ids: two different generic ids collapsing onto one AWS
  // service is the failure that renders duplicate identical nodes.
  const seen = new Map<string, string>();
  for (const node of problem.referenceSolution.nodes) {
    const id = node.componentId;
    const resolved = resolveComponentId(id);
    const prior = seen.get(resolved);
    if (prior !== undefined) {
      const how = prior === id ? `"${id}" twice` : `"${prior}" and "${id}" both -> "${resolved}"`;
      errors.push(`problems.json: reference solution #${i} ("${problem.id}") uses ${how}`);
    }
    seen.set(resolved, id);
  }
});

// --- 3. Every declared awsIcon must have a file ---
for (const c of SYSTEM_COMPONENTS) {
  if (c.awsIcon && !existsSync(join(root, "public/aws-icons", `${c.awsIcon}.svg`))) {
    errors.push(
      `${c.id}: awsIcon "${c.awsIcon}" has no file at public/aws-icons/${c.awsIcon}.svg`,
    );
  }
}

// --- 4. Catalog ids must be unique ---
const seenIds = new Set<string>();
for (const c of SYSTEM_COMPONENTS) {
  if (seenIds.has(c.id)) errors.push(`components.ts: duplicate catalog id "${c.id}"`);
  seenIds.add(c.id);
}

// --- 5. No two concepts may share a default service ---
const byTarget = new Map<string, string[]>();
for (const [concept, target] of Object.entries(CONCEPT_DEFAULT)) {
  if (target === null) continue;
  byTarget.set(target, [...(byTarget.get(target) ?? []), concept]);
}
for (const [target, concepts] of byTarget) {
  if (concepts.length > 1) {
    errors.push(`conceptMap.ts: concepts [${concepts.join(", ")}] all map to "${target}"`);
  }
}

// --- 6. Every non-pattern default must exist in the catalog ---
for (const [concept, target] of Object.entries(CONCEPT_DEFAULT)) {
  if (target !== null && !catalogIds.has(target)) {
    errors.push(
      `conceptMap.ts: "${concept}" maps to "${target}", which is not a catalog entry`,
    );
  }
}

// --- 7. Pattern concepts must be null, and only pattern concepts may be ---
for (const [concept, target] of Object.entries(CONCEPT_DEFAULT)) {
  const isPattern = PATTERN_CONCEPTS.has(concept as Concept);
  if (isPattern && target !== null) {
    errors.push(`conceptMap.ts: pattern concept "${concept}" must map to null`);
  }
  if (!isPattern && target === null) {
    errors.push(`conceptMap.ts: "${concept}" maps to null but is not in PATTERN_CONCEPTS`);
  }
}

// --- 7b. The bridge must be consistent in BOTH directions ---
// Check 6 verifies concept -> service resolves. It does not verify the reverse:
// that the target service actually declares the role it is the default for.
// App Mesh lost `concept: "service-mesh"` during a catalog edit and nothing
// caught it — reference solutions still resolved, but scoring could never
// credit a service mesh, silently, exactly like the 27/100 outage.
for (const [concept, target] of Object.entries(CONCEPT_DEFAULT)) {
  if (target === null) continue;
  const spec = SYSTEM_COMPONENTS.find((c) => c.id === target);
  if (!spec) continue; // check 6 reports this
  const declared = spec.concept === concept || (spec.satisfies ?? []).includes(concept as Concept);
  if (!declared) {
    errors.push(
      `components.ts: "${target}" is the default for concept "${concept}" but declares neither concept nor satisfies for it — scoring will never credit it`,
    );
  }
}

// --- 7c. The JSON concept list and the aws vendor map must agree ---
// vendors.json carries both `concepts` (the canonical vocabulary) and
// `vendors.aws` (the resolution map). If they drift, the MCP interchange and
// the bridge disagree about what a "concept" even is.
{
  const awsKeys = new Set(Object.keys(VENDOR_SERVICES.aws ?? {}));
  for (const concept of CONCEPTS) {
    if (!awsKeys.has(concept)) {
      errors.push(`vendors.json: concept "${concept}" is listed but has no aws entry`);
    }
  }
  for (const key of awsKeys) {
    if (!CONCEPTS.includes(key as Concept)) {
      errors.push(`vendors.json: aws entry "${key}" is not in the concepts list`);
    }
  }
}

// --- 8. Every entry's category must be a palette section ---
// An entry in an unlisted category compiles, builds, and then is invisible in
// the palette. Only this check catches it.
const paletteCategories = new Set<string>(COMPONENT_CATEGORIES);
for (const c of SYSTEM_COMPONENTS) {
  if (!paletteCategories.has(c.category)) {
    errors.push(
      `${c.id}: category "${c.category}" is not in COMPONENT_CATEGORIES, so it would not appear in the palette`,
    );
  }
}

// --- 9. Region data must stay consistent with the catalog ---
const regionCodes = new Set(AWS_REGIONS.map((r) => r.code));
for (const [serviceId, regions] of Object.entries(UNAVAILABLE_REGIONS)) {
  if (!catalogIds.has(serviceId)) {
    errors.push(`regionAvailability.ts: "${serviceId}" is not a catalog entry`);
  }
  for (const r of regions) {
    if (!regionCodes.has(r)) {
      errors.push(`regionAvailability.ts: "${serviceId}" references unknown region "${r}"`);
    }
  }
}
for (const id of UNKNOWN_AVAILABILITY) {
  if (!catalogIds.has(id)) {
    errors.push(`regionAvailability.ts: UNKNOWN_AVAILABILITY "${id}" is not a catalog entry`);
  }
}

// --- 10-12. Reference solution topology (see the topology-corrections spec) ---
// These encode three defect classes found in the shipped content: a
// `rate-limiter` hop that is not an AWS service, queues wired straight into
// datastores with no consumer, and nodes orphaned by rewiring.
// Queues, streams, and routing/fan-out services all invoke or are drained by a
// consumer; none of them writes to a datastore itself.

for (const p of PROBLEMS) {
  const ids = p.referenceSolution.nodes.map((n) => n.componentId);

  // 10. Rate limiting is a capability of API Gateway / WAF / app code, not a hop.
  if (ids.includes("rate-limiter")) {
    errors.push(`problems.ts: "${p.id}" still places a rate-limiter node`);
  }

  // 11. A queue or stream never writes to a datastore itself — a consumer does.
  // Predicates, not hand-copied id sets: the sets this check once maintained
  // are pinned extensions of the semantics module now.
  for (const e of p.referenceSolution.edges) {
    if (
      (isQueue(e.source) || isTaskScheduler(e.source)) &&
      countsAsDataStoreTarget(e.target)
    ) {
      errors.push(
        `problems.ts: "${p.id}" wires ${e.source} -> ${e.target} with no consumer between`,
      );
    }
  }

  // 12. Rewiring must not strand a node with no edges at all.
  const touched = new Set(p.referenceSolution.edges.flatMap((e) => [e.source, e.target]));
  for (const id of ids) {
    if (!touched.has(id)) {
      errors.push(`problems.ts: "${p.id}" leaves "${id}" unconnected`);
    }
  }
}

// --- 13. Every reference-solution edge must validate against the port model ---
// The reference solutions are expert-authored correct architectures, so a flag
// here is a bug in SERVICE_PORTS, not in the diagram.
for (const p of PROBLEMS) {
  for (const e of p.referenceSolution.edges) {
    const verdict = validateConnection(e.source, e.target);
    if (!verdict.ok) {
      errors.push(
        `connectionRules.ts: "${p.id}" edge ${e.source} -> ${e.target} is flagged — ${verdict.reason}`,
      );
    }
  }
}

// --- 14. Port declarations must refer to real catalog services ---
for (const id of Object.keys(SERVICE_PORTS)) {
  if (!catalogIds.has(id)) {
    errors.push(`connectionRules.ts: "${id}" is not a catalog entry`);
  }
}

// --- 15-18. Config schemas ---
for (const c of SYSTEM_COMPONENTS) {
  if (c.id === "custom" || c.category === "pattern") continue;
  const spec = SERVICE_CONFIG[c.id];

  // 15. Every configurable service needs a schema (`params: []` is valid).
  if (!spec) {
    errors.push(`serviceConfig.ts: "${c.id}" has no SERVICE_CONFIG entry`);
    continue;
  }

  // 16. Defaults must be valid, and param ids unique within a service.
  const seenParams = new Set<string>();
  for (const p of spec.params) {
    if (seenParams.has(p.id)) {
      errors.push(`serviceConfig.ts: "${c.id}" has duplicate param id "${p.id}"`);
    }
    seenParams.add(p.id);

    if (p.kind === "instance") {
      // 17. Referenced families must exist, and the default must be one of their sizes.
      const sizes: string[] = [];
      for (const fam of p.families) {
        const family = INSTANCE_FAMILIES[fam];
        if (!family) {
          errors.push(`serviceConfig.ts: "${c.id}.${p.id}" references unknown family "${fam}"`);
          continue;
        }
        sizes.push(...family.sizes.map((s) => s.size));
      }
      if (sizes.length > 0 && !sizes.includes(p.default)) {
        errors.push(
          `serviceConfig.ts: "${c.id}.${p.id}" default "${p.default}" is not in its families`,
        );
      }
    } else if (p.kind === "choice") {
      if (!p.options.some((o) => o.value === p.default)) {
        errors.push(`serviceConfig.ts: "${c.id}.${p.id}" default "${p.default}" is not an option`);
      }
    } else if (p.kind === "number") {
      if (p.default < p.min || p.default > p.max) {
        errors.push(
          `serviceConfig.ts: "${c.id}.${p.id}" default ${p.default} is outside ${p.min}..${p.max}`,
        );
      }
    }
  }

  // 18. ANTI-DRIFT: the catalog figure IS capacity at default configuration.
  const derived = deriveCapacity(c.id, defaultConfig(c.id));
  if (derived.maxQPS !== c.maxQPS) {
    errors.push(
      `serviceConfig.ts: "${c.id}" derives ${derived.maxQPS} QPS at defaults but the catalog says ${c.maxQPS} (${derived.explanation})`,
    );
  }
}

// --- 19. Derived catalog semantics must keep their pinned extension ---
// The semantics module derives what a service IS from concept roles. Pin each
// predicate's extension so a catalog edit that changes what "queue" or
// "durable store" means fails the build instead of silently changing the tick
// model, the rubric, or the bill.
const pinnedSemantics: Record<string, readonly string[]> = {
  isLoadBalancer: ["alb", "nlb", "api-gateway"],
  isQueue: ["sqs", "kinesis", "msk", "eventbridge", "sns", "firehose", "mq", "iot-core"],
  isDurableStore: ["rds", "aurora", "documentdb", "dynamodb", "s3", "efs", "fsx", "timestream", "neptune"],
  isCache: ["elasticache"],
  isEdgeService: ["alb", "nlb", "api-gateway", "cloudfront", "amplify"],
  isOutageExempt: ["route53", "cloudfront", "alb", "nlb"],
  isTaskScheduler: ["eventbridge-scheduler", "step-functions"],
  countsAsDataStoreTarget: [
    "athena", "aurora", "documentdb", "dynamodb", "efs", "elasticache", "emr",
    "eventbridge", "eventbridge-scheduler", "geospatial-index", "glue",
    "neptune", "opensearch", "rds", "redshift", "s3", "ses", "sharded-counter",
    "sns", "step-functions", "timestream",
  ],
  isCacheableTarget: [
    "athena", "aurora", "backup", "documentdb", "dynamodb", "efs", "elasticache",
    "emr", "firehose", "fsx", "glue", "kinesis", "msk", "neptune", "opensearch",
    "rds", "redshift", "s3", "timestream",
  ],
  countsAsStorage: [
    "aurora", "backup", "documentdb", "dynamodb", "efs", "elasticache", "fsx",
    "neptune", "rds", "s3", "timestream",
  ],
  isComputeCategory: [
    "amplify", "app-runner", "auto-scaling", "batch", "beanstalk", "custom",
    "ec2", "ecr", "ecs", "eks", "fargate", "lambda", "lightsail",
  ],
};
const semanticsFns: Record<string, (id: string) => boolean> = {
  isLoadBalancer,
  isQueue,
  isDurableStore,
  isCache,
  isEdgeService,
  isOutageExempt,
  isTaskScheduler,
  countsAsDataStoreTarget,
  isCacheableTarget,
  countsAsStorage,
  isComputeCategory,
};
for (const [name, expected] of Object.entries(pinnedSemantics)) {
  const actual = SYSTEM_COMPONENTS
    .filter((c) => semanticsFns[name](c.id))
    .map((c) => c.id)
    .sort();
  const wanted = [...expected].sort();
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    errors.push(
      `semantics.ts: ${name} covers [${actual.join(", ")}] but is pinned to [${wanted.join(", ")}] — the catalog drifted, or the pin needs a conscious update`,
    );
  }
}

// --- 20. The free-services list must name real catalog entries ---
for (const id of FREE_SERVICES) {
  if (!catalogIds.has(id)) {
    errors.push(`semantics.ts: FREE_SERVICES "${id}" is not a catalog entry`);
  }
}

// --- 21. The billing table must name real catalog entries ---
for (const id of Object.keys(SERVICE_BILLING)) {
  if (!catalogIds.has(id)) {
    errors.push(`billing.ts: SERVICE_BILLING "${id}" is not a catalog entry`);
  }
}

// --- 22. Manual rates are pinned so a silent change is a build failure ---
if (MANUAL_PRICES.efs.storageGBMonth !== 0.3) {
  errors.push(
    `manualPricing.ts: EFS storage pinned at $0.30/GB-mo but is $${MANUAL_PRICES.efs.storageGBMonth}/GB-mo`,
  );
}

// --- 23. Every catalog concept must resolve to a Learn entry ---
// getConceptByComponentId resolves catalog ids through the inverse bridge to
// the concept-keyed library. If a catalog concept has no library entry, the
// Learn section silently renders nothing for that service — the failure mode
// of the raw-id lookup that shipped before this check existed.
for (const c of SYSTEM_COMPONENTS) {
  if (!c.concept) continue;
  if (!CONCEPT_LIBRARY[c.concept]) {
    errors.push(
      `conceptLibrary.ts: catalog entry "${c.id}" has concept "${c.concept}" with no CONCEPT_LIBRARY entry — the Learn section resolves it to nothing`,
    );
  }
}

// --- 24. Library keys must agree with their entries' componentId ---
// The key is the id consumers look up; a mismatched inner field is a second,
// drifting copy of the same fact.
for (const [key, entry] of Object.entries(CONCEPT_LIBRARY)) {
  if (entry.componentId !== key) {
    errors.push(
      `conceptLibrary.ts: key "${key}" holds an entry whose componentId is "${entry.componentId}"`,
    );
  }
}

// --- 25. Every problem ↔ interview-data pairing must be complete ---
// CLAUDE.md: "Every problem must have an entry in interviewData.ts". The
// reverse also holds — an interview entry for a problem that does not exist
// is orphaned content the interview flow can never show.
const problemIds = new Set(PROBLEMS.map((p) => p.id));
const interviewIds = new Set(INTERVIEW_DATA.map((d) => d.problemId));
for (const id of problemIds) {
  if (!interviewIds.has(id)) {
    errors.push(`interviewData.ts: problem "${id}" has no interview entry`);
  }
}
for (const id of interviewIds) {
  if (!problemIds.has(id)) {
    errors.push(`interviewData.ts: "${id}" has no matching problem`);
  }
}

// NOTE: behavioural assertions (scoring floors, tick convergence) live in
// vitest suites, not here. This script validates DATA invariants — ids resolve,
// nothing collides, icons exist, schemas are well-formed. Keeping the two apart
// stops this file becoming the place every check lands.

// --- Report ---
// Every check must run before this block, or its failures are unreachable.
if (errors.length > 0) {
  console.error(`\ncheck-catalog: ${errors.length} problem(s)\n`);
  for (const e of errors) console.error(`  x ${e}`);
  process.exit(1);
}

// Count only solutions that actually place components (custom problems get an
// empty `{ nodes: [], edges: [] }` default).
const populatedSolutions = PROBLEMS.filter(
  (p) => p.referenceSolution.nodes.length > 0,
).length;

console.log(
  `check-catalog: OK - ${SYSTEM_COMPONENTS.length} entries, ${populatedSolutions} reference solutions`,
);
