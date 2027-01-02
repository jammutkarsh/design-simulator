/**
 * SystemForge design-context MCP server — DEPLOYED Worker flavour.
 *
 * - POST /share        store a design envelope in D1, return a token
 * - /mcp               Streamable HTTP MCP (createMcpHandler): get_design(token),
 *                      list_problems
 * - scheduled cleanup  drop design rows older than 7 days
 *
 * The agent connects to https://<worker>/mcp and reads the row the website
 * wrote — no file paths, no stdio.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { minimize, parseEnvelope, type Content, type ProblemJson } from "./contract";
// Synced from src/data/content/ + mcp/defaults.json by `npm run deploy:mcp`.
import problemsJson from "./content/problems.json";
import componentsJson from "./content/components.json";
import defaultsJson from "./content/defaults.json";

interface Env {
  DB: D1Database;
  /** Shared bearer token. Empty = auth disabled (dev). Set via the dashboard
   *  as a plain variable; keep_vars prevents deploys from wiping it. */
  SHARED_TOKEN?: string;
}

const CONTENT: Content = {
  problems: problemsJson as ProblemJson[],
  catalog: componentsJson as { id: string; concept?: string }[],
  defaults: defaultsJson as Record<string, Record<string, string | number | boolean>>,
};

/** 16-char URL-safe token; random enough that guessing is infeasible. */
function newToken(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Constant-time bearer check. Passes when SHARED_TOKEN is unset/empty. */
function authorized(request: Request, env: Env): boolean {
  const expected = env.SHARED_TOKEN;
  if (!expected) return true;
  const header = request.headers.get("Authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function createServer(env: Env): McpServer {
  const server = new McpServer({
    name: "systemforge-design",
    version: "1.0.0",
  });

  server.registerTool(
    "get_design",
    {
      title: "Get design and question",
      description:
        "Fetch a design that was shared from the SystemForge website by its token. " +
        "Returns a minimal, vendor-neutral view of the design plus the interview " +
        "question it was built for. Coordinates, icons, internal ids, and default " +
        "config values are stripped.",
      inputSchema: {
        token: z.string().describe("The token returned by the website's share action."),
      },
    },
    async ({ token }) => {
      const row = await env.DB.prepare(
        "SELECT data FROM designs WHERE token = ?",
      )
        .bind(token)
        .first<string>("data");
      if (!row) {
        return {
          content: [{ type: "text" as const, text: `No design found for token "${token}"` }],
          isError: true,
        };
      }
      try {
        const context = minimize(parseEnvelope(row), CONTENT);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(context, null, 2) }],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Stored design is invalid: ${err instanceof Error ? err.message : String(err)}`,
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

  return server;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Shared-token gate on both surfaces (matches the site's other projects).
    if (!authorized(request, env)) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    // Write path — the website POSTs the same envelope it exports.
    if (url.pathname === "/share" && request.method === "POST") {
      const raw = await request.text();
      if (raw.length > 512 * 1024) {
        return Response.json({ error: "design too large" }, { status: 413 });
      }
      try {
        parseEnvelope(raw);
      } catch (err) {
        return Response.json(
          { error: err instanceof Error ? err.message : "invalid design" },
          { status: 400 },
        );
      }
      const token = newToken();
      await env.DB.prepare(
        "INSERT INTO designs (token, data, created_at) VALUES (?, ?, ?)",
      )
        .bind(token, raw, Date.now())
        .run();
      return Response.json({
        token,
        mcpUrl: `${url.origin}/mcp`,
      });
    }

    return createMcpHandler(() => createServer(env))(request, env, ctx);
  },

  async scheduled(_controller, env) {
    await env.DB.prepare("DELETE FROM designs WHERE created_at < ?")
      .bind(Date.now() - RETENTION_MS)
      .run();
  },
} satisfies ExportedHandler<Env>;
