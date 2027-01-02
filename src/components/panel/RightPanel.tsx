"use client";

import { useEffect, useRef, useState } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Info, Trash2, Lightbulb, ChevronDown, ChevronRight, CheckSquare, BookOpen, Target, AlertTriangle, MessageCircle, Layers, Pencil } from "lucide-react";
import type { Edge } from "@xyflow/react";
import { useCanvasStore, type ComponentNodeData, type CustomEdgeData } from "@/store/canvasStore";
import { validateConnection, SERVICE_PORTS } from "@/data/connectionRules";
import { resolveComponentId } from "@/data/conceptMap";
import { useAppStore } from "@/store/appStore";
import { getProblemById } from "@/data/problems";
import { getConceptByComponentId } from "@/data/conceptLibrary";
import { SimulationControls } from "./SimulationControls";
import { ScenarioControls } from "./ScenarioControls";
import { MetricsDisplay } from "./MetricsDisplay";
import { ScoreReport } from "./ScoreReport";
import { CapacityCalculator } from "./CapacityCalculator";
import { TradeoffLog } from "./TradeoffLog";
import { TradeoffCards } from "./TradeoffCards";
import { CostReport } from "./CostReport";
import { ConfigPanel } from "./ConfigPanel";
import { AiMentorPanel } from "./AiMentorPanel";
import { useInterviewStore } from "@/store/interviewStore";
import { InterviewPhasePanel } from "@/components/interview/InterviewPhasePanel";

interface RightPanelProps {
  open?: boolean;
  onSimulate: () => void;
  variant?: "desktop" | "mobile";
}

/**
 * Explains why an edge is flagged, and what the source could legitimately
 * connect to instead. Advisory: the edge still simulates and scores normally.
 */
function EdgeConnectionNotice({ edge }: { edge: Edge }) {
  const nodes = useCanvasStore((s) => s.nodes);
  const srcNode = nodes.find((n) => n.id === edge.source);
  const dstNode = nodes.find((n) => n.id === edge.target);
  const srcId = srcNode?.data?.componentId as string | undefined;
  const dstId = dstNode?.data?.componentId as string | undefined;
  if (!srcId || !dstId) return null;

  const verdict = validateConnection(srcId, dstId);
  const srcLabel = (srcNode?.data?.label as string) ?? srcId;
  const dstLabel = (dstNode?.data?.label as string) ?? dstId;

  if (verdict.ok) {
    if (!verdict.kind) return null;
    return (
      <p className="rounded-md border border-zinc-700 bg-zinc-800/50 px-2.5 py-2 text-[11px] text-zinc-400">
        <span className="font-medium text-zinc-300">{verdict.kind}</span> traffic — {srcLabel} → {dstLabel}
      </p>
    );
  }

  const emits = SERVICE_PORTS[resolveComponentId(srcId)]?.emits ?? [];
  return (
    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200/90">
      <p className="font-medium text-amber-300">Unusual connection</p>
      <p className="mt-1">
        {dstLabel} {verdict.reason}, but {srcLabel} sends {emits.join(", ") || "nothing declared"}.
      </p>
      <p className="mt-1 text-amber-200/70">
        Kept as drawn — this is a hint, not a rule. Interview designs often need a
        service between these two.
      </p>
    </div>
  );
}

const RIGHT_SECTIONS = [
  { value: "properties", label: "Props" },
  { value: "simulation", label: "Simulate" },
  { value: "score", label: "Score" },
  { value: "capacity", label: "Capacity" },
  { value: "cost", label: "Cost" },
  { value: "tradeoffs", label: "Trade-offs" },
  { value: "ai-mentor", label: "AI Mentor" },
] as const;

function RightTabs({ onSimulate }: { onSimulate: () => void }) {
  const activeRightTab = useAppStore((s) => s.activeRightTab);
  const setActiveRightTab = useAppStore((s) => s.setActiveRightTab);
  const sectionEnabled = useAppStore((s) => s.sectionEnabled);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Props, Simulate, and Score are always available; everything else is
  // opt-in via Settings. If a hidden section was the active one, fall back
  // to Props rather than showing a blank panel.
  const OPTIONAL_OF: Partial<Record<string, "capacity" | "cost" | "tradeoffs" | "ai-mentor">> = {
    capacity: "capacity",
    cost: "cost",
    tradeoffs: "tradeoffs",
    "ai-mentor": "ai-mentor",
  };
  const sections = RIGHT_SECTIONS.filter((s) => {
    const optional = OPTIONAL_OF[s.value];
    return !optional || sectionEnabled[optional];
  });
  const effectiveTab = (() => {
    const optional = OPTIONAL_OF[activeRightTab];
    return optional && !sectionEnabled[optional] ? "properties" : activeRightTab;
  })();
  const activeLabel =
    RIGHT_SECTIONS.find((s) => s.value === effectiveTab)?.label ?? "Props";

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* Section picker — one dropdown instead of seven tabs. The panel shows
          exactly one section at a time, so a dropdown costs nothing and every
          section is reachable on any width. */}
      <div className="relative mx-2 mt-2 shrink-0">
        <button
          onClick={() => setDropdownOpen(!dropdownOpen)}
          className="flex w-full items-center justify-between rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-zinc-100"
        >
          <span>{activeLabel}</span>
          <ChevronDown className="h-3 w-3 text-zinc-500" />
        </button>
        {dropdownOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setDropdownOpen(false)} />
            <div className="absolute left-0 top-full z-50 mt-1 w-full rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-lg">
              {sections.map((section) => (
                <button
                  key={section.value}
                  onClick={() => {
                    setActiveRightTab(section.value);
                    setDropdownOpen(false);
                  }}
                  className={`flex w-full items-center px-3 py-1.5 text-left text-xs transition-colors hover:bg-zinc-800 ${
                    section.value === effectiveTab
                      ? "text-cyan-600 dark:text-cyan-500"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {section.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {effectiveTab === "properties" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <ScrollArea className="h-full">
            <div className="p-3 pb-10">
              <PropertiesTab />
            </div>
          </ScrollArea>
        </div>
      )}

      {effectiveTab === "simulation" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <ScrollArea className="h-full">
            <div className="p-3 pb-10 space-y-4">
              <SimulationControls onSimulate={onSimulate} />
              <Separator className="bg-zinc-800" />
              <ScenarioControls />
              <Separator className="bg-zinc-800" />
              <MetricsDisplay />
            </div>
          </ScrollArea>
        </div>
      )}

      {effectiveTab === "score" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <div className="h-full p-3 pb-10">
            <ScoreReport />
          </div>
        </div>
      )}

      {effectiveTab === "capacity" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <ScrollArea className="h-full">
            <div className="p-3 pb-10">
              <CapacityCalculator />
            </div>
          </ScrollArea>
        </div>
      )}

      {effectiveTab === "cost" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <ScrollArea className="h-full">
            <div className="p-3 pb-10">
              <CostReport />
            </div>
          </ScrollArea>
        </div>
      )}

      {effectiveTab === "tradeoffs" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <ScrollArea className="h-full">
            <div className="p-3 pb-10 space-y-4">
              <TradeoffLog />
              <Separator className="bg-zinc-800" />
              <TradeoffCards />
            </div>
          </ScrollArea>
        </div>
      )}

      {effectiveTab === "ai-mentor" && (
        <div className="mt-0 flex-1 overflow-hidden min-h-0">
          <div className="h-full p-3 pb-10">
            <AiMentorPanel />
          </div>
        </div>
      )}
    </div>
  );
}

export function RightPanel({ open = true, onSimulate, variant = "desktop" }: RightPanelProps) {
  const interviewMode = useInterviewStore((s) => s.mode);
  const currentPhase = useInterviewStore((s) => s.currentPhase);

  // During interview mode, show phase panel for all phases except phase 4 (HLD)
  const showInterviewPhasePanel = interviewMode === "interview" && currentPhase !== 4;

  if (variant === "mobile") {
    return (
      <div className="flex h-full w-full flex-col bg-zinc-900">
        {showInterviewPhasePanel ? <InterviewPhasePanel /> : <RightTabs onSimulate={onSimulate} />}
      </div>
    );
  }

  return (
    <aside
      className={`hidden shrink-0 flex-col border-l border-zinc-800 bg-zinc-900 overflow-hidden transition-all duration-200 md:flex ${
        open ? "w-[300px] opacity-100" : "w-0 opacity-0 border-l-0"
      }`}
      aria-hidden={!open || undefined}
      inert={!open || undefined}
    >
      {showInterviewPhasePanel ? (
        <InterviewPhasePanel />
      ) : (
        <div className="flex w-[300px] flex-1 flex-col min-h-0">
          <RightTabs onSimulate={onSimulate} />
        </div>
      )}
    </aside>
  );
}

function EdgePropertiesPanel() {
  const selectedEdgeId = useCanvasStore((s) => s.selectedEdgeId);
  const edges = useCanvasStore((s) => s.edges);
  const updateEdgeData = useCanvasStore((s) => s.updateEdgeData);
  const deleteEdge = useCanvasStore((s) => s.deleteEdge);

  const selectedEdge = edges.find((e) => e.id === selectedEdgeId);
  if (!selectedEdge) return null;


  const data = (selectedEdge.data ?? {}) as CustomEdgeData;
  const protocols: CustomEdgeData["protocol"][] = ["http", "grpc", "websocket", "pubsub", "tcp", "custom"];

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        Edge Properties
      </p>

      <EdgeConnectionNotice edge={selectedEdge} />

      <div className="space-y-2">
        {/* Label */}
        <div>
          <label className="mb-1 block text-xs text-zinc-400">Label</label>
          <input
            type="text"
            value={data.label ?? ""}
            onChange={(e) => updateEdgeData(selectedEdge.id, { label: e.target.value })}
            placeholder="e.g. /api/users"
            className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/50"
          />
        </div>

        {/* Protocol */}
        <div>
          <label className="mb-1 block text-xs text-zinc-400">Protocol</label>
          <select
            value={data.protocol ?? "http"}
            onChange={(e) => updateEdgeData(selectedEdge.id, { protocol: e.target.value as CustomEdgeData["protocol"] })}
            className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/50"
          >
            {protocols.map((p) => (
              <option key={p} value={p}>
                {p === "http" ? "HTTP" : p === "grpc" ? "gRPC" : p === "websocket" ? "WebSocket" : p === "pubsub" ? "pub/sub" : p === "tcp" ? "TCP" : "Custom"}
              </option>
            ))}
          </select>
        </div>

        {/* Sync / Async toggle */}
        <div>
          <label className="mb-1 block text-xs text-zinc-400">Communication</label>
          <div className="flex gap-1">
            <button
              onClick={() => updateEdgeData(selectedEdge.id, { async: false })}
              className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                !data.async
                  ? "bg-cyan-600/20 text-cyan-700 border border-cyan-500/30 dark:text-cyan-400"
                  : "bg-zinc-800 text-zinc-400 border border-zinc-700 hover:bg-zinc-700"
              }`}
            >
              Sync
            </button>
            <button
              onClick={() => updateEdgeData(selectedEdge.id, { async: true })}
              className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                data.async
                  ? "bg-cyan-600/20 text-cyan-700 border border-cyan-500/30 dark:text-cyan-400"
                  : "bg-zinc-800 text-zinc-400 border border-zinc-700 hover:bg-zinc-700"
              }`}
            >
              Async
            </button>
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            {data.async ? "Dashed line — asynchronous (e.g. message queue)" : "Solid line — synchronous (e.g. HTTP call)"}
          </p>
        </div>

        {/* Remove connection — clears selection via the store */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => deleteEdge(selectedEdge.id)}
          className="w-full gap-1.5 border-zinc-700 text-rose-400 hover:bg-zinc-800 hover:text-rose-300"
        >
          <Trash2 className="h-3 w-3" />
          Remove Connection
        </Button>
      </div>
    </div>
  );
}

function PropertiesTab() {
  const selectedNodeId = useCanvasStore((s) => s.selectedNodeId);
  const selectedEdgeId = useCanvasStore((s) => s.selectedEdgeId);
  const nodes = useCanvasStore((s) => s.nodes);
  const propsRef = useRef<HTMLDivElement>(null);

  // Clicking something on the canvas means "show me THIS" — scroll straight
  // to the selected item's properties, past the problem sections above it.
  useEffect(() => {
    if (!selectedNodeId && !selectedEdgeId) return;
    const t = setTimeout(() => {
      propsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 60);
    return () => clearTimeout(t);
  }, [selectedNodeId, selectedEdgeId]);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const tabs = useCanvasStore((s) => s.tabs);
  const activeTabId = useCanvasStore((s) => s.activeTabId);
  const selectedProblemId = useAppStore((s) => s.selectedProblemId);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) as
    | (typeof nodes[number] & { data: ComponentNodeData })
    | undefined;
  const problem = getProblemById(selectedProblemId);
  // Reference tabs gate config editing like every other mutation.
  const isNodeReadOnly = tabs.find((t) => t.id === activeTabId)?.readOnly === true;

  return (
    <div className="space-y-4">
      {/* Problem requirements */}
      {problem && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Requirements — {problem.title}
          </p>
          <div className="space-y-1.5">
            {[
              { label: "Reads/sec", value: new Intl.NumberFormat("en-US").format(problem.requirements.readsPerSec) },
              { label: "Writes/sec", value: new Intl.NumberFormat("en-US").format(problem.requirements.writesPerSec) },
              { label: "Storage", value: `${new Intl.NumberFormat("en-US").format(problem.requirements.storageGB)} GB` },
              { label: "Latency SLA", value: `< ${problem.requirements.latencyMs}ms` },
              { label: "Users", value: problem.requirements.users },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-md bg-zinc-800 px-2.5 py-1.5"
              >
                <span className="text-xs text-zinc-400">{item.label}</span>
                <span className="font-mono text-xs text-zinc-300">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Constraints */}
      {problem && problem.constraints.length > 0 && (
        <>
          <Separator className="bg-zinc-800" />
          <ConstraintsSection constraints={problem.constraints} />
        </>
      )}

      {/* Hints */}
      {problem && problem.hints.length > 0 && (
        <>
          <Separator className="bg-zinc-800" />
          <HintsSection hints={problem.hints} />
        </>
      )}

      <Separator className="bg-zinc-800" />

      {/* Selected item properties — when the user picks something on the
          canvas, the panel scrolls straight here, past the problem sections. */}
      <div ref={propsRef} className="scroll-mt-2">
      {selectedNode && selectedNode.type === "text" ? (
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Text Annotation
          </p>
          <div className="space-y-2">
            <div className="rounded-md bg-zinc-800 px-3 py-2">
              <p className="text-xs font-medium text-zinc-200">
                Text Note
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                Double-click (or tap) on canvas to edit
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("textnode:edit", { detail: { id: selectedNode.id } })
                )
              }
              className="w-full gap-1.5 border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Pencil className="h-3 w-3" />
              Edit text
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => deleteNode(selectedNode.id)}
              className="w-full gap-1.5 border-zinc-700 text-rose-400 hover:bg-zinc-800 hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
              Remove Note
            </Button>
          </div>
        </div>
      ) : selectedNode ? (
        (() => {
          const data = selectedNode.data as ComponentNodeData;
          return (
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Component Properties
          </p>

          <div className="space-y-2">
            <div className="rounded-md bg-zinc-800 px-3 py-2">
              <p className="text-xs font-medium text-zinc-200">
                {data.label as string}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {data.category as string} · Max {(data.maxQPS as number) === Infinity ? "\u221e" : new Intl.NumberFormat("en-US").format(data.maxQPS as number)} QPS
              </p>
            </div>

            {/* Per-service configuration; instance count lives here as `replicas`. */}
            <ConfigPanel
              nodeId={selectedNode.id}
              data={data as unknown as ComponentNodeData}
              readOnly={isNodeReadOnly}
            />

            {/* Info */}
            <div className="space-y-1">
              {[
                { label: "Base Latency", value: `${data.latencyMs}ms` },
                { label: "Scalable", value: data.scalable ? "Yes" : "No" },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-zinc-400">{item.label}</span>
                  <span className="text-zinc-300">{item.value}</span>
                </div>
              ))}
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => deleteNode(selectedNode.id)}
              className="w-full gap-1.5 border-zinc-700 text-rose-400 hover:bg-zinc-800 hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
              Remove Component
            </Button>
          </div>

          <Separator className="bg-zinc-800" />
          <LearnSection componentId={data.componentId as string} label={data.label as string} />
        </div>
          );
        })()
      ) : selectedEdgeId ? (
        <EdgePropertiesPanel />
      ) : (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800">
            <Info className="h-4 w-4 text-zinc-500" />
          </div>
          <div>
            <p className="text-xs font-medium text-zinc-400">
              No component selected
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Click a component or edge on the canvas to edit its properties.
            </p>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

function ConstraintsSection({ constraints }: { constraints: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? constraints : constraints.slice(0, 3);

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        Constraints
      </p>
      <div className="space-y-1.5">
        {shown.map((c, i) => (
          <div key={i} className="flex items-start gap-2">
            <CheckSquare className="mt-0.5 h-3 w-3 shrink-0 text-zinc-400" />
            <span className="text-xs leading-relaxed text-zinc-400">{c}</span>
          </div>
        ))}
      </div>
      {constraints.length > 3 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1 text-xs text-cyan-600 transition-colors hover:text-cyan-700 dark:text-cyan-500 dark:hover:text-cyan-300"
        >
          {expanded ? (
            <>
              <ChevronDown className="h-3 w-3" />
              Show less
            </>
          ) : (
            <>
              <ChevronRight className="h-3 w-3" />
              Show {constraints.length - 3} more
            </>
          )}
        </button>
      )}
    </div>
  );
}

function HintsSection({ hints }: { hints: { title: string; content: string }[] }) {
  const [expandedHints, setExpandedHints] = useState<Set<number>>(new Set());

  const toggleHint = (index: number) => {
    setExpandedHints((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        Hints
      </p>
      <div className="space-y-1.5">
        {hints.map((hint, i) => (
          <div
            key={i}
            className="rounded-md border border-zinc-700 bg-zinc-800 overflow-hidden"
          >
            <button
              onClick={() => toggleHint(i)}
              className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
            >
              <Lightbulb className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="flex-1 text-xs font-medium text-zinc-300">
                {hint.title}
              </span>
              {expandedHints.has(i) ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500" />
              )}
            </button>
            {expandedHints.has(i) && (
              <div className="border-t border-zinc-700 px-2.5 py-2">
                <p className="text-xs leading-relaxed text-zinc-400">
                  {hint.content}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function LearnSection({ componentId, label }: { componentId: string; label: string }) {
  const [expanded, setExpanded] = useState(false);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const concept = getConceptByComponentId(componentId);

  if (!concept) return null;

  const toggleSection = (section: string) => {
    setActiveSection((prev) => (prev === section ? null : section));
  };

  const sections = [
    {
      key: "whenToUse",
      label: "When to use",
      icon: Target,
      items: concept.whenToUse,
      accent: "text-emerald-400",
      dotAccent: "bg-emerald-400",
      bgAccent: "bg-emerald-400/10",
      borderAccent: "border-emerald-500/30",
    },
    {
      key: "tradeoffs",
      label: "Trade-offs",
      icon: AlertTriangle,
      items: concept.keyTradeoffs,
      accent: "text-amber-400",
      dotAccent: "bg-amber-400",
      bgAccent: "bg-amber-400/10",
      borderAccent: "border-amber-500/30",
    },
    {
      key: "interviewTips",
      label: "Interview tips",
      icon: MessageCircle,
      items: concept.interviewTips,
      accent: "text-cyan-600 dark:text-cyan-400",
      dotAccent: "bg-cyan-600 dark:bg-cyan-400",
      bgAccent: "bg-cyan-400/10",
      borderAccent: "border-cyan-500/30",
    },
    {
      key: "patterns",
      label: "Common patterns",
      icon: Layers,
      items: concept.commonPatterns.map((p) => p.name),
      accent: "text-violet-400",
      dotAccent: "bg-violet-400",
      bgAccent: "bg-violet-400/10",
      borderAccent: "border-violet-500/30",
    },
  ];

  return (
    <div className="space-y-2">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2 rounded-md border border-zinc-700 bg-zinc-800/50 px-2.5 py-2 text-left transition-colors hover:bg-zinc-800"
      >
        <BookOpen className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
        <span className="flex-1 text-xs font-medium text-zinc-300">
          Learn about {label}
        </span>
        {expanded ? (
          <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500" />
        )}
      </button>

      {expanded && (
        <div className="space-y-1.5">
          {sections.map((section) => {
            const Icon = section.icon;
            const isOpen = activeSection === section.key;
            return (
              <div
                key={section.key}
                className={`rounded-md border overflow-hidden transition-colors ${
                  isOpen ? `${section.borderAccent} bg-zinc-800/80` : "border-zinc-700/50 bg-zinc-800/30"
                }`}
              >
                <button
                  onClick={() => toggleSection(section.key)}
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
                >
                  <Icon className={`h-3 w-3 shrink-0 ${section.accent}`} />
                  <span className="flex-1 text-xs font-medium text-zinc-300">
                    {section.label}
                  </span>
                  {isOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500" />
                  )}
                </button>
                {isOpen && (
                  <div className="border-t border-zinc-700/50 px-2.5 py-2 space-y-1.5">
                    {section.key === "patterns"
                      ? concept.commonPatterns.map((pattern, i) => (
                          <div key={i} className="space-y-0.5">
                            <p className={`text-xs font-medium ${section.accent}`}>
                              {pattern.name}
                            </p>
                            <p className="text-[11px] leading-relaxed text-zinc-400">
                              {pattern.description}
                            </p>
                          </div>
                        ))
                      : section.key === "interviewTips"
                        ? section.items.map((item, i) => (
                            <div
                              key={i}
                              className={`flex items-start gap-2 rounded-md ${section.bgAccent} px-2 py-1.5`}
                            >
                              <span className={`mt-0.5 text-[11px] font-bold ${section.accent}`}>
                                TIP
                              </span>
                              <span className="text-[11px] leading-relaxed text-zinc-300">
                                {item}
                              </span>
                            </div>
                          ))
                        : section.items.map((item, i) => (
                            <div key={i} className="flex items-start gap-1.5">
                              <span className={`mt-1 h-1 w-1 shrink-0 rounded-full ${section.dotAccent}`} />
                              <span className="text-[11px] leading-relaxed text-zinc-400">
                                {item}
                              </span>
                            </div>
                          ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
