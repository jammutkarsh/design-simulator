"use client";

import { useCallback, useEffect, useRef, type DragEvent } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  useReactFlow,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { nodeTypes } from "./nodes/nodeTypes";
import { edgeTypes } from "./edges/edgeTypes";
import { useCanvasStore, type ComponentNodeData } from "@/store/canvasStore";
import { usePenStore } from "@/store/penStore";
import { useAppStore } from "@/store/appStore";
import { useHasHydrated } from "@/store/hydration";import { getComponentById } from "@/data/componentLookup";
import { Lock } from "lucide-react";
import { PenOverlay } from "./PenOverlay";
import { DesignTabs } from "./DesignTabs";

export function DesignCanvas() {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();

  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const onNodesChange = useCanvasStore((s) => s.onNodesChange);
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);
  const onConnect = useCanvasStore((s) => s.onConnect);
  const addNode = useCanvasStore((s) => s.addNode);
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const setSelectedNode = useCanvasStore((s) => s.setSelectedNode);
  const setSelectedEdge = useCanvasStore((s) => s.setSelectedEdge);
  const tabs = useCanvasStore((s) => s.tabs);
  const activeTabId = useCanvasStore((s) => s.activeTabId);
  const isReadOnly = tabs.find((t) => t.id === activeTabId)?.readOnly === true;
  const penMode = usePenStore((s) => s.mode);
  const isDark = useAppStore((s) => s.theme) === "dark";
  const canvasLocked = useAppStore((s) => s.canvasLocked);
  const dotColor = isDark ? "rgba(155,172,205,0.24)" : "rgba(70,85,115,0.20)";
  const lineColor = isDark ? "rgba(150,165,195,0.05)" : "rgba(70,85,115,0.05)";
  // Note mode is a one-shot placement action, not a drawing mode — it must
  // not disable panning the way pen/eraser do.
  const penActive = penMode === "pen" || penMode === "eraser";

  // Re-fit the viewport whenever the user switches canvas tabs
  const initialTabRef = useRef(true);
  useEffect(() => {
    if (initialTabRef.current) {
      initialTabRef.current = false;
      return; // initial mount is handled by the post-hydration fit below
    }
    // Wait one frame so the new tab's nodes are mounted before fitting
    const raf = requestAnimationFrame(() => {
      fitView({ padding: 0.2, duration: 300 });
    });
    return () => cancelAnimationFrame(raf);
  }, [activeTabId, fitView]);

  // Fit the restored design on load. The `fitView` prop only fires on init,
  // and stores rehydrate *after* mount (skipHydration), so at that point the
  // canvas is still empty — without this the persisted design comes back at
  // whatever zoom React Flow defaulted to. Runs once, and only for the nodes
  // that came from localStorage (later user-added nodes must not re-fit).
  const hasHydrated = useHasHydrated();
  useEffect(() => {
    // Keyed on `hasHydrated` alone so it fires exactly once: by the time it
    // flips true the restored nodes are already in the store, and a later
    // 0 -> 1 node change (the user's first drop) must not re-fit.
    if (!hasHydrated || useCanvasStore.getState().nodes.length === 0) return;
    const raf = requestAnimationFrame(() => {
      fitView({ padding: 0.2 });
    });
    return () => cancelAnimationFrame(raf);
  }, [hasHydrated, fitView]);

  // Listen for text node edits and persist them to the store
  useEffect(() => {
    function handleTextNodeUpdate(e: Event) {
      const { id, text } = (e as CustomEvent).detail;
      updateNodeData(id, { text } as Record<string, unknown>);
    }
    window.addEventListener("textnode:update", handleTextNodeUpdate);
    return () => window.removeEventListener("textnode:update", handleTextNodeUpdate);
  }, [updateNodeData]);

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      if (isReadOnly) return;

      const componentId = event.dataTransfer.getData(
        "application/systemsim-component"
      );
      if (!componentId) return;

      const component = getComponentById(componentId);
      if (!component) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const newNode: Node<ComponentNodeData> = {
        id: `${componentId}-${crypto.randomUUID()}`,
        type: "component",
        position,
        data: {
          componentId: component.id,
          label: component.label,
          icon: component.icon,
          category: component.category,
          replicas: 1,
          maxQPS: component.maxQPS,
          latencyMs: component.latencyMs,
          scalable: component.scalable,
        },
      };

      addNode(newNode);
    },
    [screenToFlowPosition, addNode, isReadOnly]
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      setSelectedNode(node.id);
      // Selection should surface its settings: Props tab in the right panel
      // (bottom sheet on touch), opened if the panel was closed.
      useAppStore.getState().setActiveRightTab("properties");
      window.dispatchEvent(new CustomEvent("app:open-right"));
    },
    [setSelectedNode]
  );

  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      setSelectedEdge(edge.id);
      useAppStore.getState().setActiveRightTab("properties");
      window.dispatchEvent(new CustomEvent("app:open-right"));
    },
    [setSelectedEdge]
  );

  const onPaneClick = useCallback(
    (event: React.MouseEvent) => {
      // Note tool: place a free-flowing text note where the pane was clicked.
      // The node mounts with `autoEdit`, so it opens its editor deterministically
      // (no event race) and is selected immediately for resizing. One-shot —
      // the tool turns itself off.
      if (usePenStore.getState().mode === "note") {
        const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        const id = `text-${crypto.randomUUID()}`;
        addNode({
          id,
          type: "text",
          position,
          data: { text: "", autoEdit: true },
          connectable: false,
        });
        setSelectedNode(id);
        usePenStore.getState().setMode("off");
        return;
      }
      setSelectedNode(null);
      setSelectedEdge(null);
    },
    [screenToFlowPosition, addNode, setSelectedNode, setSelectedEdge],
  );

  return (
    <div ref={reactFlowWrapper} className="relative flex-1 flex flex-col">
      <DesignTabs />
      <div className="relative flex-1 bg-background">
      <ReactFlow
        className="sf-canvas h-full w-full"
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={isReadOnly ? undefined : onConnect}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={{ type: "animated" }}
        fitView
        proOptions={{ hideAttribution: true }}
        panOnDrag={!penActive && !canvasLocked}
        zoomOnScroll={!penActive && !canvasLocked}
        zoomOnPinch={!penActive && !canvasLocked}
        nodesDraggable={!penActive && !isReadOnly && !canvasLocked}
        nodesConnectable={!penActive && !isReadOnly && !canvasLocked}
        elementsSelectable={!penActive && !canvasLocked}
        connectionRadius={30}
        deleteKeyCode={null}
        snapToGrid
        snapGrid={[16, 16]}
      >
        {/* Two-tier grid (fine dots + faint coarse lines), both edge-masked. */}
        <Background
          id="grid-lines"
          variant={BackgroundVariant.Lines}
          gap={120}
          lineWidth={1}
          color={lineColor}
          className="!bg-transparent"
        />
        <Background
          id="grid-dots"
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color={dotColor}
          className="!bg-transparent"
        />
      </ReactFlow>

        <PenOverlay />

        {/* Read-only hint for reference tabs */}
        {isReadOnly && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-cyan-500/30 bg-zinc-900/90 px-3 py-1 text-[11px] font-medium text-cyan-600 shadow-sm backdrop-blur dark:text-cyan-400">
            <Lock className="h-3 w-3" />
            Read-only reference
          </div>
        )}
      </div>
    </div>
  );
}
