/**
 * The design-context contract, shared by every server flavour (local stdio,
 * deployed Worker). Pure functions over JSON content — no fs, no framework —
 * so a Worker can bundle the same code as the stdio server.
 */

export const SCHEMA_VERSION = 1;
export const VENDOR = "aws";

export interface ProblemJson {
  id: string;
  title: string;
  difficulty: string;
  description: string;
  requirements: {
    readsPerSec: number;
    writesPerSec: number;
    storageGB: number;
    latencyMs: number;
    users: string;
  };
  constraints: string[];
}

export interface CatalogEntry {
  id: string;
  concept?: string;
}

export interface Content {
  problems: ProblemJson[];
  catalog: CatalogEntry[];
  /** Per-service default config values ({ componentId: { paramId: default } }). */
  defaults: Record<string, Record<string, string | number | boolean>>;
}

export interface ExportNode {
  id: string;
  type?: string;
  data?: {
    componentId?: string;
    concept?: string | null;
    label?: string;
    config?: Record<string, string | number | boolean>;
    text?: string;
  };
}

export interface ExportEdge {
  source: string;
  target: string;
  data?: { label?: string; protocol?: string; async?: boolean };
}

export interface ExportEnvelope {
  name?: string;
  problemId?: string | null;
  nodes?: ExportNode[];
  edges?: ExportEdge[];
}

export interface DesignContext {
  schemaVersion: 1;
  vendor: string;
  problem: {
    id: string;
    title: string;
    difficulty: string;
    description: string;
    requirements: ProblemJson["requirements"];
    constraints: string[];
  } | null;
  design: {
    nodes: object[];
    edges: object[];
  };
  summary: { nodeCount: number; edgeCount: number };
}

export function conceptOf(content: Content, componentId: string): string | undefined {
  return content.catalog.find((c) => c.id === componentId)?.concept;
}

/**
 * A node's config, reduced to values that differ from the service defaults.
 * Custom components have no defaults — their whole config is meaningful.
 */
export function meaningfulConfig(
  content: Content,
  componentId: string,
  config?: Record<string, string | number | boolean>,
): Record<string, string | number | boolean> | undefined {
  if (!config || Object.keys(config).length === 0) return undefined;
  const defaults = content.defaults[componentId];
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(config)) {
    if (defaults && Object.prototype.hasOwnProperty.call(defaults, key) && defaults[key] === value) {
      continue;
    }
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function minimalProblem(content: Content, problemId: string | null | undefined) {
  if (!problemId) return null;
  const p = content.problems.find((q) => q.id === problemId);
  if (!p) return null;
  // Hints and reference solutions coach the student, not the reviewer.
  return {
    id: p.id,
    title: p.title,
    difficulty: p.difficulty,
    description: p.description,
    requirements: p.requirements,
    constraints: p.constraints,
  };
}

export function minimize(envelope: ExportEnvelope, content: Content): DesignContext {
  const nodes = envelope.nodes ?? [];
  const edges = envelope.edges ?? [];

  const idByOld = new Map<string, string>();
  const outNodes: object[] = [];

  nodes.forEach((node, i) => {
    const id = `n${i + 1}`;
    idByOld.set(node.id, id);

    if (node.type === "text") {
      outNodes.push({ id, kind: "text", text: node.data?.text ?? "" });
      return;
    }

    const componentId = node.data?.componentId ?? "";
    const concept = node.data?.concept ?? conceptOf(content, componentId);
    const entry: Record<string, unknown> = {
      id,
      // Generic concept when known; raw id otherwise (custom components).
      component: concept ?? componentId,
      label: node.data?.label ?? "",
    };
    const config = meaningfulConfig(content, componentId, node.data?.config);
    if (config) entry.config = config;
    outNodes.push(entry);
  });

  const outEdges: object[] = [];
  for (const e of edges) {
    const source = idByOld.get(e.source);
    const target = idByOld.get(e.target);
    if (!source || !target) continue;
    const entry: Record<string, unknown> = { source, target };
    if (e.data?.protocol && e.data.protocol !== "http") entry.protocol = e.data.protocol;
    if (e.data?.async) entry.async = true;
    if (e.data?.label) entry.label = e.data.label;
    outEdges.push(entry);
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    vendor: VENDOR,
    problem: minimalProblem(content, envelope.problemId),
    design: { nodes: outNodes, edges: outEdges },
    summary: { nodeCount: outNodes.length, edgeCount: outEdges.length },
  };
}

export function parseEnvelope(raw: string): ExportEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null) throw new Error("not a design envelope");
  const env = parsed as ExportEnvelope;
  if (!Array.isArray(env.nodes) || !Array.isArray(env.edges)) {
    throw new Error("missing nodes/edges arrays — is this a SystemForge export?");
  }
  return env;
}
