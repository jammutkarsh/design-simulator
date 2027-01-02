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
        "Fetch a design shared from the SystemForge website. With no id, returns the " +
        "most recently shared design; pass an id from list_designs for an older one. " +
        "Returns a minimal, vendor-neutral view of the design plus the interview " +
        "question it was built for. Coordinates, icons, internal ids, and default " +
        "config values are stripped.",
      inputSchema: {
        id: z
          .string()
          .optional()
          .describe("The design's id from list_designs. Omit for the latest design."),
      },
    },
    async ({ id }) => {
      const row = id
        ? await env.DB.prepare("SELECT data FROM designs WHERE token = ?")
            .bind(id)
            .first<string>("data")
        : await env.DB.prepare("SELECT data FROM designs ORDER BY created_at DESC LIMIT 1")
            .first<string>("data");
      if (!row) {
        return {
          content: [
            {
              type: "text" as const,
              text: id ? `No design found for id "${id}"` : "No designs have been shared yet",
            },
          ],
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
    "list_designs",
    {
      title: "List shared designs",
      description:
        "List the designs shared from the website, newest first: id, name, problem, " +
        "node/edge counts, and when they were shared. Pass an id to get_design to " +
        "fetch one; omit the id to fetch the latest.",
      inputSchema: {},
    },
    async () => {
      const rows = await env.DB.prepare(
        "SELECT token, data, created_at, updated_at FROM designs ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 20",
      ).all<{ token: string; data: string; created_at: number; updated_at: number | null }>();
      const designs = (rows.results ?? []).map((r) => {
        let name = "";
        let problemId: string | null = null;
        let nodeCount = 0;
        let edgeCount = 0;
        try {
          const env2 = parseEnvelope(r.data);
          name = env2.name ?? "";
          problemId = env2.problemId ?? null;
          nodeCount = env2.nodes?.length ?? 0;
          edgeCount = env2.edges?.length ?? 0;
        } catch {
          // keep zeros for unparseable rows
        }
        return {
          id: r.token,
          name,
          problemId,
          nodeCount,
          edgeCount,
          sharedAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at ?? r.created_at).toISOString(),
        };
      });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(designs, null, 2) }],
      };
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
        "INSERT INTO designs (token, data, created_at, updated_at) VALUES (?, ?, ?, ?)",
      )
        .bind(token, raw, Date.now(), Date.now())
        .run();
      return Response.json({
        token,
        mcpUrl: `${url.origin}/mcp`,
      });
    }

    // Save path — upserts a design under its stable id, so every save of the
    // same design lands on ONE row (the "singular node"). The site's auto-save,
    // manual save, and Send-to-agent all go through here.
    if (url.pathname === "/save" && request.method === "POST") {
      const raw = await request.text();
      if (raw.length > 512 * 1024) {
        return Response.json({ error: "design too large" }, { status: 413 });
      }
      let id: string | null = null;
      try {
        const parsed = JSON.parse(raw) as { id?: string };
        id = typeof parsed.id === "string" && parsed.id.length > 0 ? parsed.id : null;
        parseEnvelope(raw);
      } catch (err) {
        return Response.json(
          { error: err instanceof Error ? err.message : "invalid design" },
          { status: 400 },
        );
      }
      const key = id ?? newToken();
      const now = Date.now();
      await env.DB.prepare(
        "INSERT INTO designs (token, data, created_at, updated_at) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT(token) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
      )
        .bind(key, raw, now, now)
        .run();
      return Response.json({
        id: key,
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
