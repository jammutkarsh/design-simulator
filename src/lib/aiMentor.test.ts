import { describe, it, expect } from "vitest";
import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  buildDesignSnapshot,
  buildMentorChat,
  buildMentorSystemPrompt,
  computeHitRateSensitivity,
  envMentorSettings,
  extractTextDelta,
  streamMentorResponse,
  trimHistory,
} from "@/lib/aiMentor";
import { testNode, testEdge } from "@/engine/testFixtures";
import { runSimulation } from "@/engine/simulator";
import type { TickResult } from "@/engine/ticks";
import type { ScoreResult } from "@/types/scoring";
import type { Problem } from "@/types/problem";

describe("extractTextDelta", () => {
  it("parses Ollama NDJSON chat chunks", () => {
    expect(
      extractTextDelta('{"model":"llama3.2","message":{"role":"assistant","content":"Hello "},"done":false}'),
    ).toBe("Hello ");
  });

  it("parses Ollama generate-style chunks", () => {
    expect(extractTextDelta('{"response":"hi","done":false}')).toBe("hi");
  });

  it("parses OpenAI-compatible SSE chunks", () => {
    expect(
      extractTextDelta('data: {"choices":[{"delta":{"content":" world"}}]}'),
    ).toBe(" world");
  });

  it("parses Anthropic content_block_delta chunks", () => {
    expect(
      extractTextDelta('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"advice"}}'),
    ).toBe("advice");
  });

  it("ignores Anthropic bookkeeping events", () => {
    expect(extractTextDelta('data: {"type":"message_start","message":{"id":"m"}}')).toBe("");
    expect(extractTextDelta('data: {"type":"content_block_stop","index":0}')).toBe("");
    expect(extractTextDelta('data: {"type":"message_stop"}')).toBe("");
    expect(extractTextDelta('data: {"type":"ping"}')).toBe("");
  });

  it("ignores [DONE], empty payloads, and garbage", () => {
    expect(extractTextDelta("data: [DONE]")).toBe("");
    expect(extractTextDelta("data:")).toBe("");
    expect(extractTextDelta("")).toBe("");
    expect(extractTextDelta("this is not json")).toBe("");
    expect(extractTextDelta("{not json")).toBe("");
  });

  it("survives a missing delta field", () => {
    expect(extractTextDelta('data: {"choices":[{"delta":{}}]}')).toBe("");
  });
});

describe("envMentorSettings", () => {
  const KEYS = [
    "NEXT_PUBLIC_AI_PROVIDER",
    "NEXT_PUBLIC_AI_BASE_URL",
    "NEXT_PUBLIC_AI_MODEL",
    "NEXT_PUBLIC_AI_API_KEY",
  ] as const;

  const withEnv = (values: Record<string, string | undefined>, fn: () => void) => {
    const saved = new Map<string, string | undefined>();
    for (const key of KEYS) {
      saved.set(key, process.env[key]);
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key];
    }
    try {
      fn();
    } finally {
      for (const key of KEYS) {
        const v = saved.get(key);
        if (v === undefined) delete process.env[key];
        else process.env[key] = v;
      }
    }
  };

  it("returns only what the environment provides", () => {
    withEnv({ NEXT_PUBLIC_AI_MODEL: "gpt-4o-mini" }, () => {
      const settings = envMentorSettings();
      expect(settings.model).toBe("gpt-4o-mini");
      expect(settings.provider).toBeUndefined();
      expect(settings.apiKey).toBeUndefined();
    });
  });

  it("accepts known providers and rejects unknown ones", () => {
    withEnv({ NEXT_PUBLIC_AI_PROVIDER: "anthropic" }, () => {
      expect(envMentorSettings().provider).toBe("anthropic");
    });
    withEnv({ NEXT_PUBLIC_AI_PROVIDER: "bogus" }, () => {
      expect(envMentorSettings().provider).toBeUndefined();
    });
  });

  it("is empty when no env is set", () => {
    withEnv({}, () => {
      expect(envMentorSettings()).toEqual({});
    });
  });
});

describe("computeHitRateSensitivity", () => {
  it("reports the no-cache origin load without mutating the input nodes", () => {
    const nodes = [testNode("cdn", "cloudfront"), testNode("app", "ec2")];
    const edges = [testEdge("cdn", "app")];
    const before = JSON.stringify(nodes);

    const sensitivity = computeHitRateSensitivity(nodes, edges, 100000, 0.9);
    expect(sensitivity).not.toBeNull();
    // At 0% hit rate the whole 100k req/s reaches EC2 (capacity 5k) — saturated.
    expect(sensitivity!.worstUtilPct).toBeGreaterThan(100);
    expect(sensitivity!.bottleneck).toBe(true);

    expect(JSON.stringify(nodes)).toBe(before); // never mutates inputs
  });

  it("sees a healthy origin at the default hit rate and saturation at 0%", () => {
    const nodes = [testNode("cdn", "cloudfront"), testNode("app", "ec2")];
    const edges = [testEdge("cdn", "app")];
    // Default 90%: EC2 sees ~1k of 10k reads (20% util). Zero-cache: all 10k (200%).
    const defaultSim = runSimulation(nodes, edges, 10000, 0.9);
    const defaultWorst = Math.max(
      ...[...defaultSim.nodeMetrics.values()]
        .filter((m) => m.incomingQPS > 0)
        .map((m) => m.utilization),
    );
    const zeroCache = computeHitRateSensitivity(nodes, edges, 10000, 0.9)!;
    expect(zeroCache.worstUtilPct).toBeGreaterThan(Math.round(defaultWorst * 100));
  });

  it("returns null when there is nothing on the request path", () => {
    expect(computeHitRateSensitivity([], [], 1000, 0.9)).toBeNull();
  });
});

describe("trimHistory", () => {
  it("keeps the tail of the conversation and never drops the streaming message", () => {
    const history = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `m${i}`,
    }));
    const trimmed = trimHistory(history, 24);
    expect(trimmed).toHaveLength(24);
    expect(trimmed[0].content).toBe("m6");
    expect(trimmed[trimmed.length - 1].content).toBe("m29");
    expect(history).toHaveLength(30); // never mutates its input
  });

  it("leaves short histories untouched", () => {
    const history = [{ role: "user" as const, content: "hi" }];
    expect(trimHistory(history)).toBe(history);
  });
});

describe("streamMentorResponse against a mock local server", () => {
  // A real model server is not available in CI; this reproduces the exact
  // wire formats Ollama (NDJSON /api/chat) and OpenAI-compatible servers
  // (SSE /chat/completions) emit, so URL construction, headers, and the
  // streaming parser are exercised end-to-end over real HTTP.
  async function withServer(
    handler: (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>,
    fn: (baseUrl: string) => Promise<void>,
  ): Promise<void> {
    const server: Server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => void Promise.resolve(handler(req, res, body)));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      await fn(`http://127.0.0.1:${port}`);
    } finally {
      await new Promise((r) => server.close(r));
    }
  }

  it("streams Ollama NDJSON from /api/chat", async () => {
    await withServer(
      (req, res, body) => {
        expect(req.url).toBe("/api/chat");
        expect(req.method).toBe("POST");
        const parsed = JSON.parse(body);
        expect(parsed.stream).toBe(true);
        expect(parsed.model).toBe("llama3.2");
        expect(parsed.messages[0].role).toBe("system");
        expect(parsed.messages[parsed.messages.length - 1].role).toBe("user");
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        res.write('{"model":"llama3.2","message":{"role":"assistant","content":"Hel"},"done":false}\n');
        res.write('{"model":"llama3.2","message":{"role":"assistant","content":"lo"},"done":true}\n');
        res.end();
      },
      async (baseUrl) => {
        const parts: string[] = [];
        await streamMentorResponse(
          { provider: "ollama", baseUrl, model: "llama3.2", nudgeMode: true },
          [{ role: "system", content: "s" }, { role: "user", content: "u" }],
          { onDelta: (d) => parts.push(d) },
        );
        expect(parts.join("")).toBe("Hello");
      },
    );
  });

  it("streams OpenAI-compatible SSE from /chat/completions", async () => {
    await withServer(
      (req, res, body) => {
        expect(req.url).toBe("/chat/completions");
        expect(req.headers.authorization).toBe("Bearer sk-test-key");
        const parsed = JSON.parse(body);
        expect(parsed.messages[0].role).toBe("system");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n');
        res.write('data: {"choices":[{"delta":{"content":" there"}}]}\n\n');
        res.write("data: [DONE]\n\n");
        res.end();
      },
      async (baseUrl) => {
        const parts: string[] = [];
        await streamMentorResponse(
          { provider: "openai", baseUrl, model: "gpt-4o-mini", apiKey: "sk-test-key", nudgeMode: false },
          [{ role: "system", content: "s" }, { role: "user", content: "u" }],
          { onDelta: (d) => parts.push(d) },
        );
        expect(parts.join("")).toBe("Hi there");
      },
    );
  });

  it("streams Anthropic SSE from /messages with its required headers and body shape", async () => {
    await withServer(
      (req, res, body) => {
        expect(req.url).toBe("/messages");
        expect(req.headers["x-api-key"]).toBe("sk-ant-key");
        expect(req.headers["anthropic-version"]).toBe("2023-06-01");
        expect(req.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
        expect(req.headers.authorization).toBeUndefined();
        const parsed = JSON.parse(body);
        expect(parsed.model).toBe("claude-opus-5-6");
        expect(parsed.max_tokens).toBe(1024);
        expect(parsed.system).toBe("system prompt");
        expect(parsed.messages).toEqual([
          { role: "user", content: "u" },
          { role: "assistant", content: "previous" },
          { role: "user", content: "SNAP\n\nfollow up?" },
        ]);
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write('data: {"type":"content_block_start","index":0}\n\n');
        res.write('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Nudge"}}\n\n');
        res.write('data: {"type":"message_stop"}\n\n');
        res.end();
      },
      async (baseUrl) => {
        const parts: string[] = [];
        await streamMentorResponse(
          {
            provider: "anthropic",
            baseUrl,
            model: "claude-opus-5-6",
            apiKey: "sk-ant-key",
            nudgeMode: true,
          },
          [
            { role: "system", content: "system prompt" },
            { role: "user", content: "u" },
            { role: "assistant", content: "previous" },
            { role: "user", content: "SNAP\n\nfollow up?" },
          ],
          { onDelta: (d) => parts.push(d) },
        );
        expect(parts.join("")).toBe("Nudge");
      },
    );
  });

  it("refuses Anthropic without an API key before any network call", async () => {
    await expect(
      streamMentorResponse(
        { provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "m", nudgeMode: true },
        [{ role: "user", content: "u" }],
        { onDelta: () => {} },
      ),
    ).rejects.toThrow(/API key/);
  });

  it("turns a 404 into a MentorConnectionError with the pull hint", async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end('{"error":"model not found"}');
      },
      async (baseUrl) => {
        await expect(
          streamMentorResponse(
            { provider: "ollama", baseUrl, model: "missing-model", nudgeMode: true },
            [{ role: "user", content: "u" }],
            { onDelta: () => {} },
          ),
        ).rejects.toThrow(/404/);
        await expect(
          streamMentorResponse(
            { provider: "ollama", baseUrl, model: "missing-model", nudgeMode: true },
            [{ role: "user", content: "u" }],
            { onDelta: () => {} },
          ),
        ).rejects.toThrow(/ollama pull missing-model/);
      },
    );
  });
});

describe("buildMentorSystemPrompt", () => {
  it("nudge mode forbids solving and asks for one Socratic question", () => {
    const p = buildMentorSystemPrompt(true);
    expect(p).toMatch(/nudge/i);
    expect(p).toMatch(/never to solve/i);
    expect(p).toMatch(/ONE pointed/i);
  });

  it("review mode demands a structured critique", () => {
    const p = buildMentorSystemPrompt(false);
    expect(p).toMatch(/Weaknesses/i);
    expect(p).toMatch(/deep-dive follow-up/i);
  });

  it("both modes treat numbers as conditional on the stated assumptions", () => {
    const nudge = buildMentorSystemPrompt(true);
    const review = buildMentorSystemPrompt(false);
    expect(nudge).toMatch(/CONDITIONAL on the stated cache assumptions/i);
    expect(review).toMatch(/CONDITIONAL on the listed assumptions/i);
    expect(nudge).toMatch(/defaulted rather than chosen/i);
    expect(review).toMatch(/default 90% hit rate/i);
  });

  it("both modes reason about staleness and invalidation", () => {
    const nudge = buildMentorSystemPrompt(true);
    const review = buildMentorSystemPrompt(false);
    for (const p of [nudge, review]) {
      expect(p).toMatch(/stale reads/);
      expect(p).toMatch(/invalidation-on-write/);
      expect(p).toMatch(/TTL capping/);
      expect(p).toMatch(/edge-vs-origin analytics/);
    }
  });
});

describe("buildMentorChat", () => {
  it("leads with the system prompt and re-attaches the snapshot to the last message", () => {
    const settings = { provider: "ollama" as const, baseUrl: "http://localhost:11434", model: "m", nudgeMode: true };
    const history = [{ role: "assistant" as const, content: "earlier" }];
    const chat = buildMentorChat(settings, "SNAP", history, "follow up?");
    expect(chat[0]).toEqual({ role: "system", content: buildMentorSystemPrompt(true) });
    expect(chat[1]).toEqual(history[0]);
    expect(chat[2].role).toBe("user");
    expect(chat[2].content).toContain("SNAP");
    expect(chat[2].content).toContain("follow up?");
  });
});

describe("buildDesignSnapshot", () => {
  const problem: Problem = {
    id: "p",
    title: "Leaderboard",
    difficulty: "Easy",
    description: "Design a leaderboard.",
    requirements: { readsPerSec: 100000, writesPerSec: 5000, storageGB: 200, latencyMs: 50, users: "20M DAU" },
    constraints: ["Top-100 < 50ms"],
    hints: [],
    referenceSolution: { nodes: [], edges: [] },
    tags: [],
  };

  const simulation: TickResult = {
    nodeMetrics: new Map([
      [
        "n1",
        {
          nodeId: "n1",
          incomingQPS: 100000,
          incomingReads: 90000,
          incomingWrites: 10000,
          absorbedReads: 0,
          effectiveQPS: 100000,
          utilization: 0.97,
          latencyMs: 42,
          latencyP99: 240,
          status: "critical",
          isBottleneck: true,
        },
      ],
    ]),
    totalLatencyMs: 42,
    bottleneckNodes: ["n1"],
    throughput: 100000,
    timestamp: 1,
    warnings: ["retry storm"],
    series: [],
    scenario: "steady",
    retryStorm: false,
  };

  const score: ScoreResult = {
    total: 53,
    categories: [
      { category: "Scalability", score: 9, maxScore: 20, feedback: ["Add a cache."], passed: [] },
    ],
    verdict: "Decent",
    tier: "decent" as const,
    summary: "ok",
  };

  it("carries problem, design, metrics, and score into one text", () => {
    const snap = buildDesignSnapshot({
      problem,
      nodes: [
        { id: "n1", componentId: "elasticache", label: "ElastiCache", service: "Amazon ElastiCache", category: "database", replicas: 2, maxQPS: 150000 },
      ],
      edges: [{ sourceLabel: "EC2", targetLabel: "ElastiCache", protocol: "http", async: false }],
      simulation,
      score,
    });
    expect(snap).toContain("Leaderboard");
    expect(snap).toContain("ElastiCache");
    expect(snap).toContain("EC2 -> ElastiCache");
    expect(snap).toContain("BOTTLENECK");
    expect(snap).toContain("retry storm");
    expect(snap).toContain("53/100");
    expect(snap).toContain("Add a cache.");
  });

  it("sends every constraint, not just the first five", () => {
    const manyConstraints: Problem = {
      ...problem,
      constraints: [
        "c1", "c2", "c3", "c4", "c5", "c6", "c7 (custom alias support)", "c8 (rate limiting)",
      ],
    };
    const snap = buildDesignSnapshot({
      problem: manyConstraints,
      nodes: [{ id: "n1", componentId: "ec2", label: "EC2", service: "Amazon EC2", category: "compute", replicas: 1, maxQPS: 5000 }],
      edges: [],
    });
    expect(snap).toContain("c7 (custom alias support)");
    expect(snap).toContain("c8 (rate limiting)");
  });

  it("labels cache hit-rate defaults vs user-set values", () => {
    const withDefaults = buildDesignSnapshot({
      nodes: [{ id: "n1", componentId: "cloudfront", label: "CloudFront", service: "Amazon CloudFront", category: "networking", replicas: 1, maxQPS: 250000 }],
      edges: [],
    });
    expect(withDefaults).toContain("CACHE ASSUMPTIONS:");
    expect(withDefaults).toContain("CloudFront: cache hit rate 90% (default, not set by user)");

    const withUserValue = buildDesignSnapshot({
      nodes: [
        { id: "n1", componentId: "cloudfront", label: "CloudFront", service: "Amazon CloudFront", category: "networking", replicas: 1, maxQPS: 250000, config: { cacheHitRate: 42 } },
      ],
      edges: [],
    });
    expect(withUserValue).toContain("CloudFront: cache hit rate 42% (set by user)");
  });

  it("includes the MODEL LIMITS block and the sensitivity line with the simulation", () => {
    const snap = buildDesignSnapshot({
      problem,
      nodes: [
        { id: "n1", componentId: "cloudfront", label: "CloudFront", service: "Amazon CloudFront", category: "networking", replicas: 1, maxQPS: 250000 },
        { id: "n2", componentId: "ec2", label: "EKS", service: "Amazon EKS", category: "containers", replicas: 1, maxQPS: 100000 },
      ],
      edges: [{ sourceLabel: "CloudFront", targetLabel: "EKS", protocol: "http" }],
      simulation,
      sensitivity: { worstLabel: "EKS", worstUtilPct: 101, bottleneck: true },
    });
    expect(snap).toContain("MODEL LIMITS: steady-state snapshot");
    expect(snap).toContain("no TTL/expiry");
    expect(snap).toContain("origin analytics see only misses");
    expect(snap).toContain("SENSITIVITY: with cache hit rate 0%, EKS util 101% (bottleneck)");
  });

  it("reports the sim config and ticked backlog/retry behaviour", () => {
    const ticked: TickResult = {
      ...simulation,
      series: [
        { t: 0, offeredQPS: 100000, deliveredQPS: 100000, backlogTotal: 0, nodeMetrics: new Map() },
        { t: 1, offeredQPS: 400000, deliveredQPS: 100000, backlogTotal: 52000, nodeMetrics: new Map() },
        { t: 2, offeredQPS: 400000, deliveredQPS: 100000, backlogTotal: 18000, nodeMetrics: new Map() },
      ],
      retryStorm: true,
      scenario: "steady",
    };
    const snap = buildDesignSnapshot({
      problem,
      nodes: [
        { id: "n1", componentId: "ec2", label: "EC2", service: "Amazon EC2", category: "compute", replicas: 1, maxQPS: 5000 },
      ],
      edges: [],
      simulation: ticked,
      simConfig: { requestsPerSec: 100000, readRatio: 0.9, scenario: "spike", autoscaling: false, retryRate: 0.5 },
    });
    expect(snap).toContain("scenario=spike");
    expect(snap).toContain("retries=0.5");
    expect(snap).toContain("backlog peaked at 52k requests");
    expect(snap).toContain("RETRY STORM detected");
    expect(snap).toContain("Peak offered load 400k req/s");
  });

  it("uses node ids to label metrics, not labels-as-ids", () => {
    const snap = buildDesignSnapshot({
      nodes: [{ id: "node-1", componentId: "elasticache", label: "ElastiCache", service: "Amazon ElastiCache", category: "database", replicas: 1, maxQPS: 100000 }],
      edges: [],
      simulation,
    });
    expect(snap).toContain("ElastiCache:");
    expect(snap).not.toContain("node-1: 97%");
  });

  it("degrades gracefully without simulation or score", () => {
    const snap = buildDesignSnapshot({
      problem,
      nodes: [{ id: "n1", componentId: "ec2", label: "EC2", service: "Amazon EC2", category: "compute", replicas: 1, maxQPS: 5000 }],
      edges: [],
    });
    expect(snap).toContain("EC2");
    expect(snap).not.toContain("SIMULATION");
    expect(snap).not.toContain("SCORE:");
  });

  it("omits config when empty", () => {
    const snap = buildDesignSnapshot({
      nodes: [{ id: "n1", componentId: "ec2", label: "EC2", service: "Amazon EC2", category: "compute", replicas: 1, maxQPS: 5000, config: {} }],
      edges: [],
    });
    expect(snap).not.toContain("{}");
  });
});
