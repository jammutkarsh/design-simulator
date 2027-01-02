import type { Problem } from "@/types/problem";
import type { SimulationConfig, SimulationResult } from "@/types/simulation";
import type { ScoreResult } from "@/types/scoring";
import type { Node, Edge } from "@xyflow/react";
import type { ComponentNodeData } from "@/store/canvasStore";
import { runSimulation } from "@/engine/simulator";
import { SERVICE_CONFIG } from "@/data/serviceConfig";
import { resolveComponentId } from "@/data/conceptMap";
import { rolesOf } from "@/scoring/concepts";

/**
 * AI Mentor — a local-LLM design reviewer.
 *
 * The app is a fully static, client-only bundle, so the mentor talks to a
 * model server the user runs on their own machine (Ollama or any
 * OpenAI-compatible server like LM Studio). No keys leave the browser, no
 * backend exists to proxy anything.
 *
 * This module holds the pure logic — snapshot/prompt building and stream
 * parsing — so it is testable without a server. `streamMentorResponse` does
 * the one network call, which is only ever invoked from an event handler.
 */

export type MentorProvider = "ollama" | "openai" | "anthropic";

export interface MentorSettings {
  provider: MentorProvider;
  baseUrl: string;
  model: string;
  /**
   * Optional API key for cloud providers (OpenAI-compatible and Anthropic).
   * Empty for local servers (Ollama, LM Studio). Stored in the browser's
   * localStorage and sent only to the configured baseUrl.
   */
  apiKey?: string;
  /** Nudge mode: Socratic hints only. Off: full structured review. */
  nudgeMode: boolean;
}

export const MENTOR_DEFAULTS: Record<MentorProvider, { baseUrl: string; model: string }> = {
  ollama: { baseUrl: "http://localhost:11434", model: "llama3.2" },
  // Same wire format for any OpenAI-compatible endpoint: OpenAI, OpenRouter,
  // DeepSeek, Groq, or a local server like LM Studio.
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  anthropic: { baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-6" },
};

/**
 * Build-time environment overrides for the AI mentor. Set these on a
 * Cloudflare Pages project (or in .env.local) to preconfigure the provider,
 * base URL, model, and API key for a deployment.
 *
 * SECURITY NOTE: NEXT_PUBLIC_ values are inlined into the client bundle at
 * build time — anyone who can load the site can read them from the JS. This
 * deployment model is only appropriate when access to the site itself is
 * restricted (e.g. Cloudflare Access). Otherwise leave them unset and enter
 * the key in the app's AI Mentor settings, where it stays in the browser.
 */
export function envMentorSettings(): Partial<MentorSettings> {
  const overrides: Partial<MentorSettings> = {};
  const provider = process.env.NEXT_PUBLIC_AI_PROVIDER;
  if (provider === "ollama" || provider === "openai" || provider === "anthropic") {
    overrides.provider = provider;
  }
  const baseUrl = process.env.NEXT_PUBLIC_AI_BASE_URL;
  if (baseUrl) overrides.baseUrl = baseUrl;
  const model = process.env.NEXT_PUBLIC_AI_MODEL;
  if (model) overrides.model = model;
  const apiKey = process.env.NEXT_PUBLIC_AI_API_KEY;
  if (apiKey) overrides.apiKey = apiKey;
  return overrides;
}

export interface MentorChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Keep persisted chat history bounded. The design snapshot is re-attached to
 * every request anyway, so ancient turns add nothing but localStorage weight.
 * Keeps the tail — the live conversation — and never cuts a message that is
 * currently streaming (it is always last).
 */
export function trimHistory(messages: MentorChatMessage[], maxMessages = 24): MentorChatMessage[] {
  if (messages.length <= maxMessages) return messages;
  return messages.slice(messages.length - maxMessages);
}

/** Raised for every failure the user can act on (server down, CORS, model missing). */
export class MentorConnectionError extends Error {}

// ─────────────────────────────────────────────────────────────────────────────
// Design snapshot — the model's view of the canvas
// ─────────────────────────────────────────────────────────────────────────────

export interface SnapshotNode {
  id: string;
  /** Catalog component id — needed to look up per-service cache assumptions. */
  componentId: string;
  label: string;
  service: string;
  category: string;
  replicas: number;
  maxQPS: number;
  config?: Record<string, unknown>;
}

export interface SnapshotEdge {
  sourceLabel: string;
  targetLabel: string;
  protocol?: string;
  async?: boolean;
}

/** Time-stepped extras carried by ticked simulation results. */
export interface SimulationExtras {
  series?: Array<{ t: number; offeredQPS: number; backlogTotal: number }>;
  retryStorm?: boolean;
}

/** Result of re-running the pure simulator with every cache hit rate at 0%. */
export interface SensitivitySummary {
  worstLabel: string;
  worstUtilPct: number;
  bottleneck: boolean;
}

export interface DesignSnapshotInput {
  problem?: Problem;
  nodes: SnapshotNode[];
  edges: SnapshotEdge[];
  simulation?: SimulationResult & SimulationExtras;
  /** The load settings the simulation ran with — context the AI needs. */
  simConfig?: Partial<SimulationConfig>;
  score?: ScoreResult;
  /** No-cache origin load, computed by computeHitRateSensitivity. */
  sensitivity?: SensitivitySummary;
}

/**
 * Re-run the pure steady-state simulator once with every cache hit rate forced
 * to 0%, and report the worst-utilization node. This tells the model how much
 * the healthy result depends on the cache assumptions — the design's exposure
 * when hits disappear. Pure and cheap (one snapshot pass); does not mutate the
 * input nodes.
 */
export function computeHitRateSensitivity(
  nodes: Node[],
  edges: Edge[],
  requestsPerSec: number,
  readRatio: number,
  labelOf?: Map<string, string>,
): SensitivitySummary | null {
  const componentNodes = nodes.filter((n) => n.type !== "text") as Node<ComponentNodeData>[];
  const zeroed: Node<ComponentNodeData>[] = componentNodes.map((n) => {
    const componentId = String((n.data as { componentId?: unknown })?.componentId ?? "");
    // Through the concept bridge: a legacy generic id (e.g. "cache") is a real
    // cache to the simulator and must be one here too.
    const resolvedId = resolveComponentId(componentId);
    const hasHitRate = (SERVICE_CONFIG[resolvedId]?.params ?? []).some(
      (p) => p.id === "cacheHitRate",
    );
    if (!hasHitRate) return n;
    const existing = (n.data as { config?: Record<string, unknown> })?.config ?? {};
    return { ...n, data: { ...n.data, config: { ...existing, cacheHitRate: 0 } } };
  });

  const sim = runSimulation(zeroed, edges, requestsPerSec, readRatio);
  let worstId = "";
  let worstUtil = -1;
  let bottleneck = false;
  for (const [id, m] of sim.nodeMetrics) {
    if (m.incomingQPS <= 0) continue;
    // Monitoring nodes accumulate every fan-in and saturate first — they are
    // telemetry sinks, not request path; the sensitivity should name where
    // the serving path breaks.
    const node = componentNodes.find((n) => n.id === id);
    const componentId = String((node?.data as { componentId?: unknown })?.componentId ?? "");
    if (rolesOf(componentId).has("monitoring")) continue;
    if (m.utilization > worstUtil) {
      worstUtil = m.utilization;
      worstId = id;
      bottleneck = m.isBottleneck;
    }
  }
  if (worstId === "") return null;
  return {
    worstLabel: labelOf?.get(worstId) ?? worstId,
    worstUtilPct: Math.round(worstUtil * 100),
    bottleneck,
  };
}

function abbrev(n: number): string {
  if (!Number.isFinite(n)) return "?";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(Math.round(n));
}

/**
 * Render the canvas + problem + metrics + score as compact text for a local
 * model. Local models have small context windows, so this is deliberately
 * terse: labels, numbers, and the app's own feedback — no prose.
 */
export function buildDesignSnapshot(input: DesignSnapshotInput): string {
  const { problem, nodes, edges, simulation, simConfig, score, sensitivity } = input;
  const lines: string[] = [];

  if (problem) {
    lines.push(`PROBLEM: ${problem.title} (${problem.difficulty})`);
    lines.push(problem.description);
    lines.push(
      `Requirements: ${problem.requirements.readsPerSec.toLocaleString()} reads/sec, ` +
        `${problem.requirements.writesPerSec.toLocaleString()} writes/sec, ` +
        `${problem.requirements.storageGB.toLocaleString()} GB, ` +
        `<${problem.requirements.latencyMs}ms latency, ${problem.requirements.users}.`,
    );
    if (problem.constraints.length > 0) {
      lines.push("Constraints (all of them):");
      for (const c of problem.constraints) lines.push(`- ${c}`);
    }
    lines.push("");
  }

  lines.push("DESIGN:");
  for (const n of nodes) {
    const parts = [
      n.service || n.label,
      n.category,
      `${n.replicas} replica${n.replicas === 1 ? "" : "s"}`,
      `capacity ${abbrev(n.maxQPS)} QPS`,
    ];
    const config = n.config && Object.keys(n.config).length > 0 ? JSON.stringify(n.config) : null;
    if (config) parts.push(config);
    lines.push(`- ${n.label}: ${parts.join(" · ")}`);
  }
  lines.push("Edges:");
  for (const e of edges) {
    const bits = [e.protocol ?? "http", e.async ? "async" : "sync"].filter(Boolean);
    lines.push(`- ${e.sourceLabel} -> ${e.targetLabel} (${bits.join(", ")})`);
  }

  // Cache assumptions — the numbers below all rest on these.
  const cacheNodes = nodes.filter((n) =>
    (SERVICE_CONFIG[resolveComponentId(n.componentId)]?.params ?? []).some(
      (p) => p.id === "cacheHitRate",
    ),
  );
  if (cacheNodes.length > 0) {
    lines.push("");
    lines.push("CACHE ASSUMPTIONS:");
    for (const n of cacheNodes) {
      const param = SERVICE_CONFIG[resolveComponentId(n.componentId)]?.params.find(
        (p) => p.id === "cacheHitRate",
      );
      const configured = n.config?.cacheHitRate;
      const pct =
        typeof configured === "number" ? configured : Number(param?.default ?? 0);
      lines.push(
        `- ${n.label}: cache hit rate ${pct}% (${
          typeof configured === "number" ? "set by user" : "default, not set by user"
        })`,
      );
    }
  }

  // Modelling limits and the no-cache sensitivity hold whether or not a run
  // has happened yet — they describe the simulator itself.
  if (nodes.length > 0) {
    lines.push("");
    lines.push("MODEL LIMITS: steady-state snapshot, no time model; caches absorb a fixed share of reads for the whole run; writes bypass caches; no TTL/expiry, no edit/mutation, no invalidation/purge; absorbed reads never reach downstream nodes, so origin analytics see only misses.");
    if (sensitivity) {
      lines.push(
        `SENSITIVITY: with cache hit rate 0%, ${sensitivity.worstLabel} util ${sensitivity.worstUtilPct}%` +
          (sensitivity.bottleneck ? " (bottleneck)" : ""),
      );
    }
  }

  if (simulation && simulation.nodeMetrics instanceof Map) {
    lines.push("");
    lines.push("SIMULATION:");

    // The load settings matter as much as the results — a spike scenario and
    // a steady run are different reviews even when final metrics look alike.
    if (simConfig) {
      lines.push(
        `Load: ${simConfig.requestsPerSec?.toLocaleString() ?? "?"} req/s, ` +
          `${Math.round((simConfig.readRatio ?? 0.9) * 100)}% reads, ` +
          `scenario=${simConfig.scenario ?? "steady"}, ` +
          `autoscaling=${simConfig.autoscaling ? "on" : "off"}, ` +
          `retries=${simConfig.retryRate ?? 0}.`,
      );
    }

    lines.push(
      `Throughput ${abbrev(simulation.throughput)} req/s, ` +
        `longest-path p50 ${simulation.totalLatencyMs.toFixed(0)}ms.`,
    );

    // Time-stepped behaviour: backlog and retry amplification only exist over
    // time, and they are exactly what the user changes between runs.
    if (simulation.series && simulation.series.length > 0) {
      const peak = simulation.series.reduce(
        (best, s) => (s.backlogTotal > best.backlogTotal ? s : best),
        simulation.series[0],
      );
      const peakOffered = Math.max(...simulation.series.map((s) => s.offeredQPS));
      if (peak.backlogTotal > 0) {
        lines.push(
          `Queue backlog peaked at ${abbrev(peak.backlogTotal)} requests (tick ${peak.t + 1}), ` +
            `final backlog ${abbrev(simulation.series[simulation.series.length - 1].backlogTotal)}.`,
        );
      } else {
        lines.push("Queue backlog stayed at zero through the run.");
      }
      lines.push(
        `Peak offered load ${abbrev(peakOffered)} req/s` +
          (simulation.retryStorm ? " — RETRY STORM detected." : "."),
      );
    }

    const byUtil = [...simulation.nodeMetrics.values()].sort(
      (a, b) => b.utilization - a.utilization,
    );
    const labelOf = new Map(nodes.map((n) => [n.id, n.label]));
    const shown = byUtil.slice(0, 8);
    lines.push("Node metrics (by utilization):");
    for (const m of shown) {
      const label = labelOf.get(m.nodeId) ?? m.nodeId;
      lines.push(
        `- ${label}: ${(m.utilization * 100).toFixed(0)}% util, ${abbrev(m.incomingQPS)} req/s, ` +
          `p50 ${m.latencyMs.toFixed(0)}ms, p99 ${m.latencyP99.toFixed(0)}ms` +
          (m.isBottleneck ? " ⚠ BOTTLENECK" : ""),
      );
    }
    if (simulation.warnings.length > 0) {
      lines.push("Warnings:");
      for (const w of simulation.warnings.slice(0, 3)) lines.push(`- ${w}`);
    }
  }

  if (score) {
    lines.push("");
    lines.push(`SCORE: ${score.total}/100 — ${score.verdict}`);
    for (const c of score.categories) {
      lines.push(`- ${c.category} ${c.score}/${c.maxScore}`);
    }
    const feedback = score.categories.flatMap((c) => c.feedback).slice(0, 5);
    if (feedback.length > 0) {
      lines.push("Scoring feedback:");
      for (const f of feedback) lines.push(`- ${f}`);
    }
  }

  return lines.join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// Prompts
// ─────────────────────────────────────────────────────────────────────────────

const NUDGE_SYSTEM_PROMPT = `You are a system-design interview mentor. The candidate is learning from "Designing Data-Intensive Applications" and practices in a simulator that runs traffic through the architecture they drew; the prompt below contains their design, the simulation metrics, and the modelling assumptions behind those metrics.

NUDGE MODE RULES — your job is to nudge, never to solve:
1. Identify the single weakest aspect of the design first.
2. Ask ONE pointed, Socratic question that leads the candidate to discover it themselves.
3. Give at most one small hint — a concept name or a question about a specific node's metric — never the fix, never the missing component's name if they haven't mentioned it.
4. Treat every number as CONDITIONAL on the stated cache assumptions and model limits — the metrics are evidence for those assumptions, never proof the design works in general. If a hit rate was defaulted rather than chosen by the candidate, call that out.
5. When the problem implies mutable data, expiry, analytics, or caching, probe what breaks when the cache assumption fails: stale reads, invalidation-on-write, TTL capping, and edge-vs-origin analytics.
6. Be encouraging, concrete, and short: at most 6 sentences, no markdown headers, no lists longer than 3 items.`;

const REVIEW_SYSTEM_PROMPT = `You are a system-design interviewer (HelloInterview style) reviewing a candidate's architecture after a traffic simulation. The prompt below contains their design, the simulation metrics, and the modelling assumptions behind those metrics.

Structure your answer exactly as:
1. What's solid — 1-2 bullets.
2. Weaknesses — 2-4 bullets, each tied to a specific number from the metrics and stated as CONDITIONAL on the listed assumptions (e.g. "holds only at the default 90% hit rate").
3. Prioritized next steps — 2-4 bullets, highest impact first, phrased as suggestions of what to think about, not finished solutions. If the problem involves mutable data, expiry, analytics, or caching, consider whether stale reads, invalidation-on-write, TTL capping, or edge-vs-origin analytics change the answer.
4. One deep-dive follow-up question for the candidate.

Be direct and specific. At most 250 words.`;

export function buildMentorSystemPrompt(nudgeMode: boolean): string {
  return nudgeMode ? NUDGE_SYSTEM_PROMPT : REVIEW_SYSTEM_PROMPT;
}

/**
 * Assemble the chat for a request. The snapshot is re-attached to the latest
 * user message so follow-up questions are answered against the current canvas
 * without relying on the model's memory.
 */
export function buildMentorChat(
  settings: MentorSettings,
  snapshot: string,
  history: MentorChatMessage[],
  latestUserText: string,
): MentorChatMessage[] {
  return [
    { role: "system", content: buildMentorSystemPrompt(settings.nudgeMode) },
    ...history,
    { role: "user", content: `${snapshot}\n\n${latestUserText}` },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Streaming
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Extract the text delta from one received line. Handles three stream formats:
 * Ollama's NDJSON (`{"message":{"content":"..."}}`), OpenAI-compatible SSE
 * (`data: {"choices":[{"delta":{"content":"..."}}]}`), and Anthropic SSE
 * (`data: {"type":"content_block_delta","delta":{"type":"text_delta",...}}`).
 * Anything unparseable returns "" — a stream must survive noise.
 */
export function extractTextDelta(line: string): string {
  const t = line.trim();
  if (!t) return "";

  if (t.startsWith("data:")) {
    const payload = t.slice(5).trim();
    if (!payload || payload === "[DONE]") return "";
    try {
      const j = JSON.parse(payload) as {
        type?: string;
        delta?: { type?: string; text?: unknown; content?: unknown };
        choices?: { delta?: { content?: unknown } }[];
      };
      if (j.type === "content_block_delta" && j.delta?.type === "text_delta") {
        return typeof j.delta.text === "string" ? j.delta.text : "";
      }
      const delta = j.choices?.[0]?.delta?.content;
      return typeof delta === "string" ? delta : "";
    } catch {
      return "";
    }
  }

  if (t.startsWith("{")) {
    try {
      const obj = JSON.parse(t) as { message?: { content?: unknown }; response?: unknown };
      const content = obj.message?.content ?? obj.response;
      return typeof content === "string" ? content : "";
    } catch {
      return "";
    }
  }

  return "";
}

export interface StreamMentorOptions {
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

interface MentorRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * Build the provider-specific request. Anthropic's Messages API differs from
 * the chat-completions shape: the system prompt is a top-level field, the
 * endpoint is /messages, `max_tokens` is required, and direct browser access
 * must be explicitly declared with a dedicated header.
 */
function buildMentorRequest(
  settings: MentorSettings,
  messages: MentorChatMessage[],
): MentorRequest {
  const base = settings.baseUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (settings.provider === "anthropic") {
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    const turns = messages.filter((m) => m.role !== "system");
    return {
      url: `${base}/messages`,
      headers: {
        ...headers,
        "x-api-key": settings.apiKey ?? "",
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: { model: settings.model, max_tokens: 1024, system, messages: turns, stream: true },
    };
  }

  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }
  return {
    url: settings.provider === "ollama" ? `${base}/api/chat` : `${base}/chat/completions`,
    headers,
    body: { model: settings.model, messages, stream: true },
  };
}

/**
 * Stream a chat completion from a local or cloud model server. The single
 * network call in the feature; everything else is pure.
 */
export async function streamMentorResponse(
  settings: MentorSettings,
  messages: MentorChatMessage[],
  options: StreamMentorOptions,
): Promise<void> {
  if (settings.provider === "anthropic" && !settings.apiKey?.trim()) {
    throw new MentorConnectionError(
      "Anthropic needs an API key — add it under AI Mentor settings.",
    );
  }

  const request = buildMentorRequest(settings, messages);

  let res: Response;
  try {
    res = await fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: options.signal,
    });
  } catch {
    if (options.signal?.aborted) return;
    const hint =
      settings.provider === "ollama"
        ? "Is Ollama running (`ollama serve`)? If it is, it may be blocking this origin — restart it with OLLAMA_ORIGINS=*."
        : settings.provider === "anthropic"
          ? "Anthropic allows direct browser access only when the request carries the required header (it does). Check your network or API key."
          : "Check your network, base URL, and API key. Some providers block browser requests (CORS) — OpenAI and OpenRouter allow them; local servers must permit this origin.";
    throw new MentorConnectionError(`Could not reach ${request.url}. ${hint}`);
  }

  if (!res.ok) {
    let hint = "";
    if (res.status === 401 || res.status === 403) {
      hint = " Check your API key.";
    } else if (res.status === 404 && settings.provider === "ollama") {
      hint = ` Model "${settings.model}" not found — pull it with \`ollama pull ${settings.model}\`.`;
    } else if (res.status === 404) {
      hint = ` Model "${settings.model}" not found — check the model name.`;
    } else if (res.status === 429) {
      hint = " Rate limited or out of quota — try again in a bit.";
    }
    throw new MentorConnectionError(`Model server returned HTTP ${res.status}.${hint}`);
  }

  if (!res.body) {
    throw new MentorConnectionError("Model server returned an empty response body.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (options.signal?.aborted) return;
      const delta = extractTextDelta(line);
      if (delta) options.onDelta(delta);
    }
  }

  const tail = extractTextDelta(buffer);
  if (tail) options.onDelta(tail);
}
