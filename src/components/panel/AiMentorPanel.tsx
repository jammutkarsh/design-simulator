"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Send, Settings2, Sparkles, Square, Trash2 } from "lucide-react";
import type { Node, Edge } from "@xyflow/react";
import { useCanvasStore, type ComponentNodeData, type CustomEdgeData } from "@/store/canvasStore";
import { useSimulationStore } from "@/store/simulationStore";
import { useAppStore } from "@/store/appStore";
import { useAiMentorStore } from "@/store/aiMentorStore";
import { getProblemById } from "@/data/problems";
import { getComponentById } from "@/data/componentLookup";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import {
  buildDesignSnapshot,
  buildMentorChat,
  computeHitRateSensitivity,
  MentorConnectionError,
  streamMentorResponse,
  type SnapshotEdge,
  type SnapshotNode,
} from "@/lib/aiMentor";
import { nodeLabels } from "@/engine/analyze";

const inputClass =
  "w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/50";

// ─────────────────────────────────────────────────────────────────────────────
// Markdown-lite rendering. Never uses dangerouslySetInnerHTML: model output is
// rendered as React elements only, so nothing it says can inject markup.
// ─────────────────────────────────────────────────────────────────────────────

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-zinc-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else {
      parts.push(
        <code key={key++} className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[11px] text-cyan-600 dark:text-cyan-300">
          {token.slice(1, -1)}
        </code>
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function MentorBlock({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith("### "))
          return (
            <p key={i} className="pt-1 text-xs font-semibold text-zinc-200">
              {renderInline(trimmed.slice(4))}
            </p>
          );
        if (trimmed.startsWith("## "))
          return (
            <p key={i} className="pt-1 text-xs font-bold text-zinc-100">
              {renderInline(trimmed.slice(3))}
            </p>
          );
        if (trimmed.startsWith("# "))
          return (
            <p key={i} className="pt-1 text-sm font-bold text-zinc-50">
              {renderInline(trimmed.slice(2))}
            </p>
          );
        if (/^[-*•] /.test(trimmed))
          return (
            <p key={i} className="flex gap-1.5 text-xs leading-relaxed text-zinc-300">
              <span className="shrink-0 text-zinc-500">•</span>
              <span>{renderInline(trimmed.slice(2))}</span>
            </p>
          );
        if (/^\d+[.)] /.test(trimmed))
          return (
            <p key={i} className="flex gap-1.5 text-xs leading-relaxed text-zinc-300">
              <span className="shrink-0 font-medium text-zinc-500">{trimmed.match(/^\d+/)?.[0]}.</span>
              <span>{renderInline(trimmed.replace(/^\d+[.)] /, ""))}</span>
            </p>
          );
        return (
          <p key={i} className="text-xs leading-relaxed text-zinc-300">
            {renderInline(line)}
          </p>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Panel
// ─────────────────────────────────────────────────────────────────────────────

export function AiMentorPanel() {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const result = useSimulationStore((s) => s.result);
  const scoreResult = useSimulationStore((s) => s.scoreResult);
  const simConfig = useSimulationStore((s) => s.config);
  const selectedProblemId = useAppStore((s) => s.selectedProblemId);
  const showToast = useAppStore((s) => s.showToast);

  const provider = useAiMentorStore((s) => s.provider);
  const baseUrl = useAiMentorStore((s) => s.baseUrl);
  const model = useAiMentorStore((s) => s.model);
  const apiKey = useAiMentorStore((s) => s.apiKey);
  const nudgeMode = useAiMentorStore((s) => s.nudgeMode);
  const messages = useAiMentorStore((s) => s.messages);
  const streaming = useAiMentorStore((s) => s.streaming);
  const error = useAiMentorStore((s) => s.error);
  const setProvider = useAiMentorStore((s) => s.setProvider);
  const setBaseUrl = useAiMentorStore((s) => s.setBaseUrl);
  const setModel = useAiMentorStore((s) => s.setModel);
  const setApiKey = useAiMentorStore((s) => s.setApiKey);
  const setNudgeMode = useAiMentorStore((s) => s.setNudgeMode);
  const addMessage = useAiMentorStore((s) => s.addMessage);
  const appendToLast = useAiMentorStore((s) => s.appendToLast);
  const setStreaming = useAiMentorStore((s) => s.setStreaming);
  const setError = useAiMentorStore((s) => s.setError);
  const clearChat = useAiMentorStore((s) => s.clearChat);
  const pendingAutoReview = useAiMentorStore((s) => s.pendingAutoReview);
  const consumeAutoReview = useAiMentorStore((s) => s.consumeAutoReview);

  const [draft, setDraft] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-grow the draft box with its content (capped, then it scrolls).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const buildSnapshot = (): string => {
    const componentNodes = nodes.filter(
      (n) => n.type === "component" && n.data,
    ) as Node<ComponentNodeData>[];

    const snapshotNodes: SnapshotNode[] = componentNodes.map((n) => {
      const comp = getComponentById(String(n.data.componentId));
      return {
        id: n.id,
        componentId: String(n.data.componentId),
        label: String(n.data.label ?? n.data.componentId),
        service: comp?.awsService ?? String(n.data.componentId),
        category: String(n.data.category ?? "unknown"),
        replicas: Number(n.data.replicas ?? 1),
        maxQPS: Number(n.data.maxQPS ?? 0),
        config: n.data.config,
      };
    });

    const labelOf = nodeLabels(nodes);
    const snapshotEdges: SnapshotEdge[] = (edges as Edge<CustomEdgeData>[]).map((e) => ({
      sourceLabel: labelOf.get(e.source) ?? e.source,
      targetLabel: labelOf.get(e.target) ?? e.target,
      protocol: e.data?.protocol,
      async: e.data?.async,
    }));

    // Ticked results carry `series` + `retryStorm` beyond the base shape —
    // the store holds the ticked result directly, so no cast is needed for
    // scenario changes to show up in the review.
    return buildDesignSnapshot({
      problem: getProblemById(selectedProblemId),
      nodes: snapshotNodes,
      edges: snapshotEdges,
      simulation: result ?? undefined,
      simConfig,
      score: scoreResult ?? undefined,
      sensitivity: computeHitRateSensitivity(
        nodes,
        edges,
        simConfig.requestsPerSec,
        simConfig.readRatio,
        labelOf,
      ) ?? undefined,
    });
  };

  const send = async (userText: string) => {
    if (streaming) return;
    const componentCount = nodes.filter((n) => n.type === "component").length;
    if (componentCount === 0) {
      showToast("Draw a design first — the mentor reviews what's on the canvas", "info");
      return;
    }

    const snapshot = buildSnapshot();
    const settings = { provider, baseUrl, model, apiKey, nudgeMode };
    const chat = buildMentorChat(settings, snapshot, messages, userText);

    addMessage({ role: "user", content: userText });
    addMessage({ role: "assistant", content: "" });
    setError(null);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamMentorResponse(settings, chat, {
        signal: controller.signal,
        onDelta: (delta) => appendToLast(delta),
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof MentorConnectionError
          ? err.message
          : "Something went wrong talking to the local model.";
      setError(message);
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const reviewText = nudgeMode
    ? "Review my design and nudge me toward making it more robust."
    : "Review my design.";

  // "Ask AI" from the command palette lands here: consume the one-shot flag
  // and send the current design automatically.
  useEffect(() => {
    if (!pendingAutoReview || streaming) return;
    consumeAutoReview();
    void send(reviewText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoReview, streaming]);

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Mode + settings row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex overflow-hidden rounded-md border border-zinc-700">
          <button
            onClick={() => setNudgeMode(true)}
            aria-pressed={nudgeMode}
            className={`px-2 py-1 text-[11px] font-medium transition-colors ${
              nudgeMode ? "bg-violet-500/20 text-violet-300" : "bg-zinc-800 text-zinc-400 hover:text-zinc-300"
            }`}
          >
            Nudge
          </button>
          <button
            onClick={() => setNudgeMode(false)}
            aria-pressed={!nudgeMode}
            className={`px-2 py-1 text-[11px] font-medium transition-colors ${
              !nudgeMode ? "bg-violet-500/20 text-violet-300" : "bg-zinc-800 text-zinc-400 hover:text-zinc-300"
            }`}
          >
            Full review
          </button>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                clearChat();
                showToast("Chat history cleared", "info");
              }}
              title="Clear chat history"
              aria-label="Clear chat history"
              className="text-zinc-400 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            title="Local AI settings"
            className="text-zinc-400"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Settings */}
      {settingsOpen && (
        <div className="space-y-2 rounded-md border border-zinc-800 bg-zinc-900/60 p-2">
          <div className="flex gap-1.5">
            {(["ollama", "openai", "anthropic"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setProvider(p)}
                aria-pressed={provider === p}
                className={`flex-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                  provider === p
                    ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                    : "bg-zinc-800 text-zinc-400 hover:text-zinc-300"
                }`}
              >
                {p === "ollama" ? "Ollama" : p === "openai" ? "OpenAI" : "Anthropic"}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://localhost:11434"
            aria-label="Server base URL"
            className={inputClass}
          />
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="llama3.2"
            aria-label="Model name"
            className={inputClass}
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              provider === "ollama" ? "API key — leave empty for Ollama" : "API key (sk-…)"
            }
            aria-label="API key"
            className={inputClass}
          />
          <p className="text-[11px] leading-relaxed text-zinc-500">
            {provider === "ollama" && (
              <>
                Fully local: install Ollama, then <code className="text-cyan-600 dark:text-cyan-400">ollama pull llama3.2</code>.
                Nothing leaves your machine.
              </>
            )}
            {provider === "openai" && (
              <>
                Works with OpenAI, OpenRouter, DeepSeek, Groq, or any OpenAI-compatible
                server (LM Studio: <code className="text-cyan-600 dark:text-cyan-400">http://localhost:1234/v1</code>, no key).
              </>
            )}
            {provider === "anthropic" && (
              <>
                Requires a Claude API key; requests go straight from your browser to Anthropic.
              </>
            )}{" "}
            Your key is stored only in this browser and sent only to the server above.
          </p>
        </div>
      )}

      {/* Transcript */}
      <ScrollArea className="min-h-0 flex-1 rounded-md border border-zinc-800">
        <div className="space-y-3 p-2.5">
          {messages.length === 0 && (
            <div className="flex flex-col items-center gap-2.5 py-6 text-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800">
                <Bot className="h-4 w-4 text-zinc-400" />
              </div>
              <p className="max-w-[220px] text-xs text-zinc-500">
                {nudgeMode
                  ? "Nudge mode: your mentor asks Socratic questions and drops hints — it won't hand you the answer."
                  : "Full review: a structured interviewer critique of the current design."}
              </p>
              <p className="max-w-[220px] text-[11px] text-zinc-500">
                Pick your model first: click the <Settings2 className="inline h-3 w-3" /> gear
                above — Ollama (local, free), OpenAI, or Anthropic.
              </p>
              <Button size="sm" onClick={() => send(reviewText)} disabled={streaming}>
                <Sparkles className="h-3.5 w-3.5" />
                Review my design
              </Button>
            </div>
          )}

          {messages.map((m, i) => {
            // A stream interrupted mid-flight (or a reload during one) can
            // leave an empty assistant bubble — drop it unless it is the one
            // actively streaming right now.
            if (m.role === "assistant" && !m.content && !streaming) return null;
            return m.role === "user" ? (
              <div key={i} className="ml-auto max-w-[85%] rounded-lg rounded-tr-sm bg-cyan-500/10 px-2.5 py-1.5">
                <p className="text-xs text-cyan-600 dark:text-cyan-200">{m.content}</p>
              </div>
            ) : (
              <div key={i} className="max-w-full rounded-lg rounded-tl-sm border border-zinc-800 bg-zinc-900/80 px-2.5 py-2">
                {m.content ? (
                  <MentorBlock content={m.content} />
                ) : (
                  <p className="animate-pulse text-xs text-zinc-500">Thinking…</p>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>

      {error && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200">
          {error}
        </div>
      )}

      {/* Input row */}
      <div className="flex items-end gap-1.5">
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; ⌘/Ctrl+Enter (and Shift+Enter) insert a newline.
            if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
              e.preventDefault();
              if (draft.trim() && !streaming) {
                send(draft.trim());
                setDraft("");
              }
            }
          }}
          rows={1}
          placeholder="Ask a follow-up… (Enter to send, ⌘+Enter for a new line)"
          aria-label="Ask the mentor"
          className={`${inputClass} max-h-40 resize-none overflow-y-auto leading-relaxed`}
        />
        {streaming ? (
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => abortRef.current?.abort()}
            title="Stop"
            aria-label="Stop generating"
          >
            <Square className="h-3 w-3" />
          </Button>
        ) : (
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => {
              if (draft.trim()) {
                send(draft.trim());
                setDraft("");
              }
            }}
            disabled={!draft.trim()}
            title="Send"
            aria-label="Send"
          >
            <Send className="h-3 w-3" />
          </Button>
        )}
      </div>
    </div>
  );
}
