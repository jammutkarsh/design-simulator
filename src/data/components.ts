import type { ComponentCategory, SystemComponent } from "@/types/component";
import componentsData from "./content/components.json";

/**
 * The component catalog — source of truth is `content/components.json`.
 *
 * This file only re-exports the JSON with the catalog's static types. Every
 * catalog entry must still satisfy the structural invariants (category in
 * COMPONENT_CATEGORIES, unique concept targets, reference solutions resolve
 * through the bridge) — `npm run check:catalog` enforces those against the
 * JSON.
 */
export const SYSTEM_COMPONENTS: SystemComponent[] =
  componentsData as SystemComponent[];

export const CATEGORY_STYLE: Record<
  ComponentCategory,
  { label: string; chip: string; icon: string; ring: string }
> = {
  networking: { label: "Networking", chip: "bg-blue-500/10", icon: "text-blue-400", ring: "ring-blue-500/25" },
  compute: { label: "Compute", chip: "bg-violet-500/10", icon: "text-violet-400", ring: "ring-violet-500/25" },
  containers: { label: "Containers", chip: "bg-indigo-500/10", icon: "text-indigo-400", ring: "ring-indigo-500/25" },
  storage: { label: "Storage", chip: "bg-amber-500/10", icon: "text-amber-400", ring: "ring-amber-500/25" },
  database: { label: "Database", chip: "bg-sky-500/10", icon: "text-sky-400", ring: "ring-sky-500/25" },
  integration: { label: "Integration", chip: "bg-emerald-500/10", icon: "text-emerald-400", ring: "ring-emerald-500/25" },
  analytics: { label: "Analytics", chip: "bg-teal-500/10", icon: "text-teal-400", ring: "ring-teal-500/25" },
  security: { label: "Security", chip: "bg-rose-500/10", icon: "text-rose-400", ring: "ring-rose-500/25" },
  observability: { label: "Observability", chip: "bg-cyan-500/10", icon: "text-cyan-400", ring: "ring-cyan-500/25" },
  ai: { label: "AI & ML", chip: "bg-fuchsia-500/10", icon: "text-fuchsia-400", ring: "ring-fuchsia-500/25" },
  devtools: { label: "Developer Tools", chip: "bg-lime-500/10", icon: "text-lime-400", ring: "ring-lime-500/25" },
  pattern: { label: "Patterns", chip: "bg-zinc-500/10", icon: "text-zinc-300", ring: "ring-zinc-500/25" },
  // Legacy keys — retained so nodes persisted before the AWS catalog keep their color.
  messaging: { label: "Messaging", chip: "bg-emerald-500/10", icon: "text-emerald-400", ring: "ring-emerald-500/25" },
  infrastructure: { label: "Infrastructure", chip: "bg-cyan-500/10", icon: "text-cyan-400", ring: "ring-cyan-500/25" },
};

/**
 * Categories shown as palette sections, in display order.
 *
 * Every catalog entry must use one of these, or its components silently
 * disappear from the palette — a hole that type-checking cannot see, so
 * `npm run check:catalog` enforces it. The legacy `messaging` and
 * `infrastructure` keys are intentionally absent here: no catalog entry uses
 * them any more, but they remain in CATEGORY_STYLE so nodes persisted before
 * the AWS catalog still render with color.
 */
export const COMPONENT_CATEGORIES = [
  "networking",
  "compute",
  "containers",
  "database",
  "storage",
  "integration",
  "analytics",
  "security",
  "observability",
  "ai",
  "devtools",
  "pattern",
] as const satisfies readonly ComponentCategory[];
