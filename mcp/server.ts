/**
 * SystemForge design-context MCP server — LOCAL stdio flavour.
 *
 * Exposes the interview question and a vendor-neutral, minimal view of a
 * saved design to a more capable agent. All minimization lives in
 * contract.ts, shared with the deployed Worker flavour.
 *
 * Run: npm run mcp   (stdio transport)
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  minimize,
  parseEnvelope,
  type Content,
  type ProblemJson,
} from "../mcp-worker/src/contract";

const json = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const CONTENT: Content = {
  problems: JSON.parse(json("../src/data/content/problems.json")) as ProblemJson[],
  catalog: JSON.parse(json("../src/data/content/components.json")),
  defaults: JSON.parse(json("./defaults.json")),
};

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
      const context = minimize(parseEnvelope(raw), CONTENT);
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
          CONTENT.problems.map((p) => ({ id: p.id, title: p.title, difficulty: p.difficulty })),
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
