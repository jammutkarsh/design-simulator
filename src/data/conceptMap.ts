import type { Concept } from "@/types/component";
import { SYSTEM_COMPONENTS } from "@/data/components";
import vendorsData from "./content/vendors.json";

/**
 * The concept bridge — source of truth is `content/vendors.json`.
 *
 * The content layer (problems, reference solutions, the MCP interchange)
 * speaks the GENERIC vocabulary (`"dns"`, `"cdn"`, `"app-server"`, …). Each
 * vendor resolves those concepts to its own catalog ids; designs are
 * vendor-neutral until the moment a service must be placed on the canvas.
 *
 * Today only `aws` is populated. Adding GCP or Azure later is data: fill in
 * `vendors.json` for that vendor, and the UI switch simply resolves against
 * it. A concept that maps to `null` renders as itself (pattern concepts).
 */
export type Vendor = "aws" | "gcp" | "azure";

export const VENDORS: readonly Vendor[] = ["aws", "gcp", "azure"];

export const CONCEPTS: readonly Concept[] = vendorsData.concepts as Concept[];

/**
 * Concepts that describe an architectural pattern rather than a purchasable
 * service. They stay first-class catalog entries under category "pattern"
 * and never map to a vendor service.
 */
export const PATTERN_CONCEPTS: ReadonlySet<Concept> = new Set<Concept>(
  vendorsData.patternConcepts as Concept[],
);

/**
 * Per-vendor resolution: concept -> that vendor's service id, or null for
 * pattern concepts. `Partial` because non-aws vendors are empty until their
 * catalogs exist.
 */
export const VENDOR_SERVICES: Record<Vendor, Partial<Record<Concept, string | null>>> =
  vendorsData.vendors as Record<Vendor, Partial<Record<Concept, string | null>>>;

/**
 * Generic concept -> default service id (the AWS catalog, since it is the
 * only vendor populated today). Kept as a flat export for the many call
 * sites that predate the vendor split.
 *
 * INVARIANT: no two concepts may share a value within a vendor. loadReference
 * round-robins duplicate componentIds, so a collision does not mis-wire a
 * diagram, but it does render two identical-looking nodes in a reference
 * solution — which reads as a mistake to the candidate. check-catalog
 * enforces this.
 */
export const CONCEPT_DEFAULT: Record<Concept, string | null> =
  VENDOR_SERVICES.aws as Record<Concept, string | null>;

/**
 * Translate a content-layer id into the catalog id to place on canvas for a
 * given vendor. Returns the input unchanged when it is already a catalog id
 * or unknown (unknown ids belong to user-created custom components).
 */
export function resolveComponentId(id: string, vendor: Vendor = "aws"): string {
  const mapped = VENDOR_SERVICES[vendor]?.[id as Concept];
  return mapped ?? id;
}

/** Inverse lookup: which generic concept does this catalog entry represent? */
export function conceptOf(componentId: string): Concept | undefined {
  return SYSTEM_COMPONENTS.find((c) => c.id === componentId)?.concept;
}
