/**
 * SystemForge design-context MCP server.
 *
 * Exposes the interview question and a vendor-neutral, minimal view of a
 * saved design to a more capable agent. Reads only JSON — problems.json,
 * vendors.json, components.json, defaults.json — no TypeScript, so it can
 * ship anywhere the JSON files ship.
 *
 * Run: npm run mcp   (stdio transport)
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

/* ── Static content (JSON only) ──────────────────────────────────────────── */

const json = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

interface CatalogEntry {
  id: string;
  concept?: string;
}

const CATALOG = JSON.parse(json("../src/data/content/components.json")) as CatalogEntry[];
const PROBLEMS = JSON.parse(json("../src/data/content/problems.json")) as ProblemJson[];
const DEFAULTS = JSON.parse(json("./defaults.json")) as Record<
  string,
  Record<string, string | number | boolean>
>;

/** The vendor the app resolves concepts against today. The app's export does
 *  not carry a vendor yet; when the GCP/Azure switch lands, the export will,
 *  and this becomes a read of that field. */
const VENDOR = "aws";

/* ── Export file shapes (kept structural; the app validates on import) ───── */

interface ExportNode {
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

interface ExportEdge {
  source: string;
  target: string;
  data?: { label?: string; protocol?: string; async?: boolean };
}

interface ExportEnvelope {
  name?: string;
  problemId?: string | null;
  nodes?: ExportNode[];
  edges?: ExportEdge[];
}

interface ProblemJson {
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

/* ── Contract builders ───────────────────────────────────────────────────── */

const conceptOf = (componentId: string): string | undefined =>
  CATALOG.find((c) => c.id === componentId)?.concept;

/**
 * A node's config, reduced to values that differ from the service defaults.
 * Custom components have no defaults — their whole config is meaningful.
 */
function meaningfulConfig(componentId: string, config?: Record<string, string | number | boolean>) {
  if (!config || Object.keys(config).length === 0) return undefined;
  const defaults = DEFAULTS[componentId];
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(config)) {
    if (defaults && Object.prototype.hasOwnProperty.call(defaults, key) && defaults[key] === value) {
      continue;
    }
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function minimalProblem(problemId: string | null | undefined) {
  if (!problemId) return null;
  const p = PROBLEMS.find((q) => q.id === problemId);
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

function minimize(envelope: ExportEnvelope) {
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
    const concept = node.data?.concept ?? conceptOf(componentId);
    const entry: Record<string, unknown> = {
      id,
      // Generic concept when known; raw id otherwise (custom components).
      component: concept ?? componentId,
      label: node.data?.label ?? "",
    };
    const config = meaningfulConfig(componentId, node.data?.config);
    if (config) entry.config = config;
    outNodes.push(entry);
  });

  const outEdges = edges
    .map((e) => {
      const source = idByOld.get(e.source);
      const target = idByOld.get(e.target);
      if (!source || !target) return null;
      const entry: Record<string, unknown> = { source, target };
      if (e.data?.protocol && e.data.protocol !== "http") entry.protocol = e.data.protocol;
      if (e.data?.async) entry.async = true;
      if (e.data?.label) entry.label = e.data.label;
      return entry;
    })
    .filter((e): e is Record<string, unknown> => e !== null);

  return {
    schemaVersion: 1,
    vendor: VENDOR,
    problem: minimalProblem(envelope.problemId),
    design: { nodes: outNodes, edges: outEdges },
    summary: { nodeCount: outNodes.length, edgeCount: outEdges.length },
  };
}

function parseEnvelope(raw: string): ExportEnvelope {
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

/* ── Server ──────────────────────────────────────────────────────────────── */

const server = new McpServer({
  name: "systemforge-design",
  version: "1.0.0",
});

server.registerTool(
  "get_design",
  {
    title: "Get design and question",
    description:
      "Read a SystemForge design export and return a minimal, vendor-neutral " +
      "view of the design plus the interview question it was built for. " +
      "Coordinates, icons, internal ids, and default config values are stripped.",
    inputSchema: {
      path: z
        .string()
        .describe("Absolute path to the design JSON exported from SystemForge."),
    },
  },
  async ({ path }) => {
    let raw: string;
    try {
      raw = readFileSync(path, "utf8");
    } catch {
      return {
        content: [
          { type: "text" as const, text: `Could not read file at ${path}` },
        ],
        isError: true,
      };
    }
    try {
      const context = minimize(parseEnvelope(raw));
      return {
        content: [{ type: "text" as const, text: JSON.stringify(context, null, 2) }],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Invalid design file: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

server.registerTool(
  "list_problems",
  {
    title: "List interview problems",
    description:
      "List the interview questions the simulator ships with, as id/title/difficulty.",
    inputSchema: {},
  },
  async () => ({
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          PROBLEMS.map((p) => ({ id: p.id, title: p.title, difficulty: p.difficulty })),
          null,
          2,
        ),
      },
    ],
  }),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
