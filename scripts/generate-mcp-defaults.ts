/**
 * Generates `mcp/defaults.json` — the default value of every config param for
 * every catalog service — so the MCP server can filter a node's config down to
 * what the user actually changed, without executing any TypeScript.
 *
 * Re-run with `npm run mcp:defaults` after adding a config param to a service;
 * the output is committed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { SYSTEM_COMPONENTS } from "../src/data/components";
import { defaultConfig } from "../src/data/serviceConfig";

const defaults: Record<string, Record<string, string | number | boolean>> = {};
for (const c of SYSTEM_COMPONENTS) {
  const cfg = defaultConfig(c.id);
  if (Object.keys(cfg).length > 0) defaults[c.id] = cfg;
}

const out = new URL("../mcp/defaults.json", import.meta.url);
mkdirSync(new URL("../mcp/", import.meta.url), { recursive: true });
writeFileSync(out, JSON.stringify(defaults, null, 2) + "\n");
console.log(`mcp/defaults.json: ${Object.keys(defaults).length} services with config params`);
