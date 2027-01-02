# SystemForge design-context MCP

A local MCP server (stdio) and a deployed MCP server (Cloudflare Workers +
D1, Streamable HTTP) that hand a more capable agent the **interview
question** and a **minimal, vendor-neutral view of a design** — nothing else.

The contract is shared: `mcp-worker/src/contract.ts` is the single source;
`mcp/server.ts` (local) and `mcp-worker/src/index.ts` (deployed) both consume
it, so the two flavours can never drift.

## Deployed flavour (recommended)

The website's **File ▸ Send to agent** POSTs the current design to the
Worker's `/share` endpoint, which stores it in **D1** as a JSON blob and
returns a token. The agent connects to the Worker's `/mcp` endpoint and calls
`get_design(token)` — the same minimal contract, now served from the database
instead of a local file.

- Endpoint: `https://system-design.utkarshchourasia.in/mcp` (Worker routes
  `/mcp*` and `/share` on the site's own domain; everything else stays on
  Pages. `systemforge-mcp.jammutkarsh.workers.dev` also works.)
- Share API: `POST https://system-design.utkarshchourasia.in/share`
- Save API: `POST https://system-design.utkarshchourasia.in/save` — upserts a
  design under its stable id (`{ ...envelope, id }`); every save of the same
  design lands on ONE row. The site's manual save, auto-save (before switching
  problems), and Send-to-agent all use it.
- Table: `designs(token TEXT PRIMARY KEY, data TEXT /* envelope JSON blob */,
  created_at INTEGER)`, rows pruned by the daily cron after 7 days.
- Site variables (build): `NEXT_PUBLIC_AGENT_API_URL =
  https://system-design.utkarshchourasia.in` and `NEXT_PUBLIC_AGENT_TOKEN`
  (the shared token). Unset, the button is hidden.

### Shared-token auth

One bearer token protects both surfaces, same pattern as the rest of the
projects:

- **Worker:** plain variable `SHARED_TOKEN` (Workers & Pages →
  systemforge-mcp → Settings → Variables and Secrets → add as **Variable**,
  not secret). `keep_vars: true` means deploys never wipe it. Empty =
  auth disabled.
- **Site:** `NEXT_PUBLIC_AGENT_TOKEN` with the same value — the share button
  sends it as `Authorization: Bearer <token>`.
- **Agent client:** pass the same header in the MCP config. Both read the
  token from `SYSTEM_DESIGN_MCP` in the environment — nothing is stored:

OpenCode (`~/.config/opencode/opencode.json`):

```json
{
  "mcp": {
    "servers": {
      "systemforge-design": {
        "type": "remote",
        "url": "https://system-design.utkarshchourasia.in/mcp",
        "headers": { "Authorization": "Bearer {env:SYSTEM_DESIGN_MCP}" }
      }
    }
  }
}
```

Claude Code (user scope, all projects):

```sh
claude mcp add -s user -t http systemforge-design \
  https://system-design.utkarshchourasia.in/mcp \
  -H 'Authorization: Bearer ${SYSTEM_DESIGN_MCP}'
```

Deploy / migrate:

```bash
npm run deploy:mcp                  # syncs content JSONs + deploys the worker
npx wrangler d1 migrations apply systemforge-designs --remote  # on schema change
```

## Local flavour (stdio)

```bash
npm run mcp          # stdio transport
npm run mcp:defaults # regenerate defaults.json after adding config params
```

OpenCode (`opencode.json`):

```json
{
  "mcp": {
    "systemforge-design": {
      "type": "local",
      "command": ["npm", "run", "mcp"],
      "cwd": "/path/to/system-design-simulator"
    }
  }
}
```

## Tools

### `get_design`

| input | |
|---|---|
| local: `path` | Absolute path to a design JSON exported from SystemForge |
| deployed: `id` (optional) | Design id from `list_designs`; omit for the most recently shared design |

Returns:

```json
{
  "schemaVersion": 1,
  "vendor": "aws",
  "problem": {
    "id": "url-shortener",
    "title": "URL Shortener",
    "difficulty": "Easy",
    "description": "Design a URL shortening service like Bitly or TinyURL…",
    "requirements": {
      "readsPerSec": 100000,
      "writesPerSec": 1000,
      "storageGB": 75000,
      "latencyMs": 100,
      "users": "100M DAU"
    },
    "constraints": ["…"]
  },
  "design": {
    "nodes": [
      { "id": "n1", "component": "dns", "label": "Route 53" },
      { "id": "n2", "component": "cdn", "label": "CloudFront", "config": { "cacheHitRate": 95 } },
      { "id": "n3", "component": "app-server", "label": "EC2", "config": { "replicas": 4 } },
      { "id": "n4", "kind": "text", "text": "write path" }
    ],
    "edges": [
      { "source": "n1", "target": "n2" },
      { "source": "n2", "target": "n3", "protocol": "grpc", "label": "/api/redirect" },
      { "source": "n3", "target": "n4", "async": true }
    ]
  },
  "summary": { "nodeCount": 4, "edgeCount": 3 }
}
```

- `component` is the **generic concept** (`dns`, `cdn`, `app-server`, …) — never a vendor service id. Custom components keep their raw id.
- `config` contains only values that differ from the service defaults.
- `vendor` is the vendor the app resolves concepts against (constant `aws` until the GCP/Azure switch ships).
- Node ids are re-keyed `n1..nN` in array order; edges reference the new ids.

### `list_designs`

No input. Lists the designs shared from the website, newest first — `id`,
`name`, `problemId`, `nodeCount`, `edgeCount`, `sharedAt`.

### `list_problems`

No input. Returns `[{ "id", "title", "difficulty" }]` for all 39 questions.

## What is stripped (and why)

| Export field | Fate |
|---|---|
| node `position`, `sourceHandle`/`targetHandle` | dropped — pixel/port internals mean nothing to a reasoning agent |
| internal node/edge ids | re-keyed `n1..nN` |
| `icon`/`awsIcon`, `category` | dropped — catalog chrome |
| `maxQPS`, `latencyMs`, `scalable`, `why` | dropped — catalog-derived, not the user's design |
| `strokes` (freehand pen), edge `type` | dropped — visual only |
| default config values | dropped — only what the user changed remains |
| problem `hints`, reference solution | dropped — coach the student, not the reviewer |
| edge defaults | `protocol` omitted when `http`, `async` omitted when `false`, empty labels omitted |

## The data contract underneath

- `src/data/content/problems.json` — the question catalog (also what `list_problems` serves).
- `src/data/content/vendors.json` — the concept vocabulary + per-vendor concept→service maps (`aws` populated; `gcp`/`azure` empty shells).
- `src/data/content/components.json` — the catalog, used here only for the concept fallback on older exports.
- `mcp/defaults.json` — generated from `serviceConfig` by `npm run mcp:defaults`.
