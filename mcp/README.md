# SystemForge design-context MCP

A local MCP server that hands a more capable agent the **interview question** and a **minimal, vendor-neutral view of a design** — nothing else.

The server reads only JSON (`problems.json`, `vendors.json`, `components.json`, `defaults.json`). No TypeScript executes at serve time.

## Run

```bash
npm run mcp          # stdio transport
npm run mcp:defaults # regenerate defaults.json after adding config params
```

## Tools

### `get_design`

| input | |
|---|---|
| `path` | Absolute path to a design JSON exported from SystemForge (File ▸ Export as JSON) |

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

## Client config

OpenCode (`opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "systemforge-design": {
      "type": "local",
      "command": ["npm", "run", "mcp"],
      "cwd": "/path/to/system-design-simulator"
    }
  }
}
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "systemforge-design": {
      "command": "npm",
      "args": ["run", "mcp"],
      "cwd": "/path/to/system-design-simulator"
    }
  }
}
```

## The data contract underneath

- `src/data/content/problems.json` — the question catalog (also what `list_problems` serves).
- `src/data/content/vendors.json` — the concept vocabulary + per-vendor concept→service maps (`aws` populated; `gcp`/`azure` empty shells).
- `src/data/content/components.json` — the catalog, used here only for the concept fallback on older exports.
- `mcp/defaults.json` — generated from `serviceConfig` by `npm run mcp:defaults`.
