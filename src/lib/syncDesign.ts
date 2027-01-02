/**
 * Design → D1 sync.
 *
 * Every save (manual, Send-to-agent, or the auto-save before switching
 * problems) upserts the design under its stable tab id — one row per design,
 * updated in place. Silent no-op when NEXT_PUBLIC_AGENT_API_URL is unset.
 */

import type { Edge, Node } from "@xyflow/react";
import type { Stroke } from "@/store/penStore";
import { useCanvasStore } from "@/store/canvasStore";
import { usePenStore } from "@/store/penStore";
import { buildEnvelope } from "@/lib/exportCanvas";

function agentBase(): string | null {
  const base = process.env.NEXT_PUBLIC_AGENT_API_URL;
  return base ? base.replace(/\/$/, "") : null;
}

function agentHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const token = process.env.NEXT_PUBLIC_AGENT_TOKEN;
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

/** UPSERT one design (keyed by its stable id) into D1. Throws on failure. */
export async function syncDesignToD1(
  designId: string,
  nodes: Node[],
  edges: Edge[],
  name: string,
  strokes: Stroke[] = [],
): Promise<void> {
  const base = agentBase();
  if (!base) return;
  const res = await fetch(`${base}/save`, {
    method: "POST",
    headers: agentHeaders(),
    body: JSON.stringify({ ...buildEnvelope(nodes, edges, name, strokes), id: designId }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Save to agent failed (${res.status}): ${body.slice(0, 200)}`);
  }
}

/**
 * Fire-and-forget auto-save of the active design tab: local persistence is
 * already the store's job, this pushes the design to D1 so the agent sees the
 * latest state. Skips reference tabs and empty canvases; never throws.
 */
export function autoSaveActiveDesign(): void {
  try {
    const store = useCanvasStore.getState();
    const tab = store.tabs.find((t) => t.id === store.activeTabId);
    if (!tab || tab.id.startsWith("ref-")) return;
    if (store.nodes.length === 0) return;
    const { strokes } = usePenStore.getState();
    void syncDesignToD1(tab.id, store.nodes, store.edges, tab.label, strokes).catch(
      (err) => console.warn("auto-save to agent failed", err),
    );
  } catch {
    // never let a sync problem interrupt the user's flow
  }
}
