"use client";

import { useCallback, useEffect, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { X } from "lucide-react";
import { TopBar } from "./top-bar";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { RightPanel } from "@/components/panel/RightPanel";
import { DesignCanvas } from "@/components/canvas/DesignCanvas";
import { useAppStore } from "@/store/appStore";
import { useCanvasStore } from "@/store/canvasStore";
import { useSimulationStore } from "@/store/simulationStore";
import { useSavedDesignsStore } from "@/store/savedDesignsStore";
import { usePenStore } from "@/store/penStore";
import { syncDesignToD1 } from "@/lib/syncDesign";
import { analyze, componentNodesOf, metricsToUpdates } from "@/engine/analyze";
import { scoreDesign } from "@/scoring/scorer";
import { PROBLEMS } from "@/data/problems";
import { loadReferenceIntoTab } from "@/lib/loadReference";
import { Toast } from "@/components/ui/Toast";
import { SaveDialog } from "@/components/dialogs/SaveDialog";
import { LoadDialog } from "@/components/dialogs/LoadDialog";
import { CreateProblemDialog } from "@/components/dialogs/CreateProblemDialog";
import { CreateComponentDialog } from "@/components/dialogs/CreateComponentDialog";
import { SettingsDialog } from "@/components/dialogs/SettingsDialog";
import { useInterviewStore } from "@/store/interviewStore";
import { useAiMentorStore } from "@/store/aiMentorStore";
import { useIsMobile } from "@/hooks/useBreakpoint";
import { CommandPalette } from "@/components/CommandPalette";
import { HowItWorksDialog } from "@/components/dialogs/HowItWorksDialog";
import { Walkthrough } from "@/components/Walkthrough";
import { rehydrateAllStores } from "@/store/hydration";

export function AppShell() {
  const isMobile = useIsMobile();
  const leftSidebarOpen = useAppStore((s) => s.leftSidebarOpen);
  const rightPanelOpen = useAppStore((s) => s.rightPanelOpen);
  const toggleLeftSidebar = useAppStore((s) => s.toggleLeftSidebar);
  const toggleRightPanel = useAppStore((s) => s.toggleRightPanel);

  // Mobile drawer state — local, does not persist
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);

  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [loadDialogOpen, setLoadDialogOpen] = useState(false);
  const [loadDialogImport, setLoadDialogImport] = useState(false);
  const [createProblemDialogOpen, setCreateProblemDialogOpen] = useState(false);
  const [createComponentDialogOpen, setCreateComponentDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);

  // Load persisted state from localStorage once, after mount. All stores use
  // `skipHydration: true` (so SSR and first client render agree), so without
  // this call nothing would ever be restored — the canvas, saved designs,
  // custom components, etc. would reset on every refresh / new tab.
  useEffect(() => {
    rehydrateAllStores();
  }, []);

  const timerRunning = useInterviewStore((s) => s.timerRunning);
  const tickTimer = useInterviewStore((s) => s.tickTimer);

  const handleToggleLeft = useCallback(() => {
    if (isMobile) setMobileSidebarOpen((v) => !v);
    else toggleLeftSidebar();
  }, [isMobile, toggleLeftSidebar]);

  const handleToggleRight = useCallback(() => {
    if (isMobile) setMobileRightOpen((v) => !v);
    else toggleRightPanel();
  }, [isMobile, toggleRightPanel]);

  // Close any open mobile drawers when we transition to desktop
  // (render-time adjustment — https://react.dev/learn/you-might-not-need-an-effect)
  if (!isMobile && (mobileSidebarOpen || mobileRightOpen)) {
    setMobileSidebarOpen(false);
    setMobileRightOpen(false);
  }

  // On tablets (768–1023px) default the right panel to closed on first load
  // so the canvas gets the space. Runs once; the user can still toggle it.
  useEffect(() => {
    if (
      window.matchMedia("(min-width: 768px) and (max-width: 1023px)").matches &&
      useAppStore.getState().rightPanelOpen
    ) {
      useAppStore.getState().toggleRightPanel();
    }
  }, []);

  // Save writes the active tab back to the design it is bound to; an unbound
  // scratch tab goes through the name dialog (Save As). Reference tabs are
  // never bound, so saving one always creates a new design.
  const handleSave = useCallback(() => {
    const canvas = useCanvasStore.getState();
    const tab = canvas.tabs.find((t) => t.id === canvas.activeTabId);
    if (tab?.designId && useSavedDesignsStore.getState().updateDesign(tab.designId)) {
      // Keep the agent's D1 copy in step with the file.
      const { strokes } = usePenStore.getState();
      void syncDesignToD1(tab.id, canvas.nodes, canvas.edges, tab.label, strokes).catch(
        (err) => console.warn("save to agent failed", err),
      );
      return;
    }
    setSaveDialogOpen(true);
  }, []);
  const handleSaveAs = useCallback(() => setSaveDialogOpen(true), []);
  const handleLoad = useCallback(() => {
    setLoadDialogImport(false);
    setLoadDialogOpen(true);
  }, []);
  const handleImport = useCallback(() => {
    setLoadDialogImport(true);
    setLoadDialogOpen(true);
  }, []);

  // Surface the right panel (desktop toggle if closed; mobile bottom sheet).
  const openRightPanel = useCallback(() => {
    const app = useAppStore.getState();
    if (isMobile) {
      setMobileRightOpen(true);
    } else if (!app.rightPanelOpen) {
      app.toggleRightPanel();
    }
  }, [isMobile]);

  // Selecting a node/edge on the canvas asks the right panel to open to Props.
  useEffect(() => {
    function handleOpenRight() {
      openRightPanel();
    }
    window.addEventListener("app:open-right", handleOpenRight);
    return () => window.removeEventListener("app:open-right", handleOpenRight);
  }, [openRightPanel]);

  const handleSimulate = useCallback(() => {
    const { nodes, edges } = useCanvasStore.getState();
    const { config } = useSimulationStore.getState();

    if (componentNodesOf(nodes).length === 0) {
      useAppStore.getState().showToast("No components to simulate", "info");
      return;
    }

    // Show the results where they land.
    useAppStore.getState().setActiveRightTab("simulation");
    openRightPanel();

    useSimulationStore.getState().setRunning(true);

    setTimeout(() => {
      // Always time-stepped now. Under the "steady" scenario this converges to
      // exactly what the snapshot engine computed — check-catalog asserts it —
      // so scoring and cost keep reading the same final-tick numbers as before.
      const result = analyze(nodes, edges, config);

      useCanvasStore.getState().updateAllNodeData(metricsToUpdates(result.nodeMetrics));

      useSimulationStore.getState().setResult(result);
      useSimulationStore.getState().setRunning(false);
      useAppStore.getState().showToast("Simulation complete!", "success");
    }, 100);
  }, [openRightPanel]);

  const handleScore = useCallback(() => {
    const { nodes, edges } = useCanvasStore.getState();
    const componentNodes = componentNodesOf(nodes);

    if (componentNodes.length === 0) {
      useAppStore.getState().showToast("No components to score", "info");
      return;
    }

    // Pass the latest simulation's metrics explicitly — the cost rule reads
    // them instead of runtime fields written back onto node data.
    const metrics = useSimulationStore.getState().result?.nodeMetrics ?? null;
    const result = scoreDesign(componentNodes, edges, metrics);
    useSimulationStore.getState().setScoreResult(result);
    useSimulationStore.getState().setShowScore(true);
    useAppStore.getState().setActiveRightTab("score");
    openRightPanel();

    useAppStore.getState().showToast("Design scored!", "success");
  }, [openRightPanel]);

  const handleClearCanvas = useCallback(() => {
    useCanvasStore.getState().clearCanvas();
    useAppStore.getState().showToast("Canvas cleared", "info");
  }, []);

  const handlePickProblem = useCallback(() => {
    useAppStore.getState().setActiveLeftTab("problems");
    if (isMobile) setMobileSidebarOpen(true);
    else useAppStore.getState().setLeftSidebarOpen(true);
  }, [isMobile]);

  const handleLoadReference = useCallback(() => {
    const problemId = useAppStore.getState().selectedProblemId;
    const problem = PROBLEMS.find((p) => p.id === problemId);
    if (!problem) {
      useAppStore.getState().showToast("Pick a problem first", "info");
      handlePickProblem();
      return;
    }
    loadReferenceIntoTab(problem);
  }, [handlePickProblem]);

  // The top-bar Reference button is a toggle: on shows the selected problem's
  // reference, off returns to the user's own design — the first non-reference
  // tab (My Design when it's still open; it may have been closed).
  const handleToggleReference = useCallback(() => {
    const store = useCanvasStore.getState();
    if (store.activeTabId?.startsWith("ref-")) {
      const own =
        store.tabs.find((t) => t.id === "my-design") ??
        store.tabs.find((t) => !t.id.startsWith("ref-"));
      if (own) store.switchTab(own.id);
      useAppStore.getState().showToast("Back to your design", "info");
    } else {
      handleLoadReference();
    }
  }, [handleLoadReference]);

  // "Ask AI" (command palette): open the mentor panel and auto-send the
  // current design for a nudge. The one-shot store flag survives the panel
  // being unmounted, so it fires regardless of mount timing.
  const handleAskAI = useCallback(() => {
    // The mentor section is opt-in; asking for it means you want it.
    useAppStore.getState().setSectionEnabled("ai-mentor", true);
    useAppStore.getState().setActiveRightTab("ai-mentor");
    openRightPanel();
    useAiMentorStore.getState().requestAutoReview();
  }, [openRightPanel]);

  // Practice interview starts immediately — no setup dialog. The user clicked
  // the button, so they want practice mode: start the timer and surface the
  // phase guide in the right panel. If the active tab is the model answer
  // (auto-opened on problem selection), switch to the user's own design so
  // the Requirements phase doesn't show the solution. The Reference toggle
  // still works during the interview if they want to peek.
  const handleStartInterview = useCallback(() => {
    const canvas = useCanvasStore.getState();
    const activeTab = canvas.tabs.find((t) => t.id === canvas.activeTabId);
    if (activeTab && activeTab.id.startsWith("ref-")) {
      const own =
        canvas.tabs.find((t) => t.id === "my-design") ??
        canvas.tabs.find((t) => !t.id.startsWith("ref-"));
      if (own) canvas.switchTab(own.id);
    }
    useInterviewStore.getState().startInterview();
    const app = useAppStore.getState();
    if (isMobile) {
      setMobileRightOpen(true);
    } else if (!app.rightPanelOpen) {
      app.toggleRightPanel();
    }
  }, [isMobile]);

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
        return;
      }

      // e.key is "S" (uppercase) when Shift is held — normalize for shortcuts
      const key = e.key.toLowerCase();

      if (e.key === "Delete" || e.key === "Backspace") {
        const { selectedNodeId, selectedEdgeId, deleteNode, deleteEdge, tabs, activeTabId } =
          useCanvasStore.getState();
        const isReadOnlyTab = tabs.find((t) => t.id === activeTabId)?.readOnly === true;
        if (isReadOnlyTab) return;
        if (selectedNodeId) {
          e.preventDefault();
          deleteNode(selectedNodeId);
        } else if (selectedEdgeId) {
          e.preventDefault();
          deleteEdge(selectedEdgeId);
        }
      }

      // Command palette — Cmd/Ctrl+K (toggle)
      if (key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setCommandOpen((v) => !v);
        return;
      }

      // Undo / Redo — Cmd/Ctrl+Z, redo via Shift+Z or Ctrl+Y. The store keeps
      // a 50-entry history per tab; read-only tabs stay read-only.
      if (key === "z" && (e.metaKey || e.ctrlKey)) {
        const { tabs, activeTabId, undo, redo } = useCanvasStore.getState();
        const isReadOnlyTab = tabs.find((t) => t.id === activeTabId)?.readOnly === true;
        if (!isReadOnlyTab) {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        }
      }
      if (key === "y" && (e.metaKey || e.ctrlKey)) {
        const { tabs, activeTabId, redo } = useCanvasStore.getState();
        const isReadOnlyTab = tabs.find((t) => t.id === activeTabId)?.readOnly === true;
        if (!isReadOnlyTab) {
          e.preventDefault();
          redo();
        }
      }

      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleSimulate();
      }

      if (key === "s" && (e.metaKey || e.ctrlKey) && e.shiftKey) {
        e.preventDefault();
        handleScore();
      }

      if (key === "s" && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault();
        handleSave();
      }

      if (key === "o" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleLoad();
      }

      if (e.key === "Escape") {
        if (mobileSidebarOpen) setMobileSidebarOpen(false);
        else if (mobileRightOpen) setMobileRightOpen(false);
        else {
          // Clears both node and edge selection
          useCanvasStore.getState().setSelectedNode(null);
          useCanvasStore.getState().setSelectedEdge(null);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSimulate, handleScore, handleSave, handleLoad, mobileSidebarOpen, mobileRightOpen]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      tickTimer();
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, tickTimer]);

  return (
    <ReactFlowProvider>
      <div className="flex h-full flex-col">
        <TopBar
          onSimulate={handleSimulate}
          onScore={handleScore}
          onClearCanvas={handleClearCanvas}
          onSave={handleSave}
          onSaveAs={handleSaveAs}
          onLoad={handleLoad}
          onImport={handleImport}
          onToggleReference={handleToggleReference}
          onStartInterview={handleStartInterview}
          onOpenSettings={() => setSettingsDialogOpen(true)}
          onToggleLeft={handleToggleLeft}
          onToggleRight={handleToggleRight}
        />

        <div className="relative flex flex-1 overflow-hidden">
          {/* Desktop inline sidebar (hidden on mobile) */}
          <Sidebar
            open={leftSidebarOpen}
            onCreateProblem={() => setCreateProblemDialogOpen(true)}
            onCreateCustomComponent={() => setCreateComponentDialogOpen(true)}
            variant="desktop"
          />

          <DesignCanvas />

          {/* Desktop inline right panel (hidden on mobile) */}
          <RightPanel open={rightPanelOpen} onSimulate={handleSimulate} variant="desktop" />

          {/* Mobile: sidebar drawer from left */}
          {isMobile && (
            <>
              {/* Backdrop */}
              <div
                className={`absolute inset-0 z-30 bg-black/60 transition-opacity md:hidden ${
                  mobileSidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
                onClick={() => setMobileSidebarOpen(false)}
              />
              {/* Drawer */}
              <div
                className={`absolute inset-y-0 left-0 z-40 flex w-[85%] max-w-[320px] flex-col border-r border-zinc-800 bg-zinc-900 shadow-xl transition-transform md:hidden ${
                  mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
                }`}
                aria-hidden={!mobileSidebarOpen}
                inert={!mobileSidebarOpen || undefined}
              >
                <div className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 px-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Library</span>
                  <button
                    onClick={() => setMobileSidebarOpen(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    aria-label="Close sidebar"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <Sidebar
                    onCreateProblem={() => {
                      setCreateProblemDialogOpen(true);
                      setMobileSidebarOpen(false);
                    }}
                    onCreateCustomComponent={() => {
                      setCreateComponentDialogOpen(true);
                      setMobileSidebarOpen(false);
                    }}
                    onComponentAdded={() => setMobileSidebarOpen(false)}
                    variant="mobile"
                  />
                </div>
              </div>

              {/* Mobile: right panel as bottom sheet */}
              <div
                className={`absolute inset-0 z-30 bg-black/60 transition-opacity md:hidden ${
                  mobileRightOpen ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
                onClick={() => setMobileRightOpen(false)}
              />
              <div
                className={`absolute inset-x-0 bottom-0 z-40 flex h-[70dvh] max-h-[85dvh] flex-col rounded-t-2xl border-t border-zinc-800 bg-zinc-900 shadow-2xl transition-transform md:hidden ${
                  mobileRightOpen ? "translate-y-0" : "translate-y-full"
                }`}
                aria-hidden={!mobileRightOpen}
                inert={!mobileRightOpen || undefined}
              >
                <div className="flex shrink-0 items-center justify-between pt-2">
                  <div className="flex-1" />
                  <div className="sheet-handle" />
                  <div className="flex flex-1 justify-end pr-3">
                    <button
                      onClick={() => setMobileRightOpen(false)}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                      aria-label="Close panel"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="min-h-0 flex-1 pb-[env(safe-area-inset-bottom)]">
                  <RightPanel onSimulate={handleSimulate} variant="mobile" />
                </div>
              </div>
            </>
          )}
        </div>

        <Toast />

        <SaveDialog open={saveDialogOpen} onClose={() => setSaveDialogOpen(false)} />
        <LoadDialog
          open={loadDialogOpen}
          importOnOpen={loadDialogImport}
          onClose={() => setLoadDialogOpen(false)}
        />
        <CreateProblemDialog open={createProblemDialogOpen} onClose={() => setCreateProblemDialogOpen(false)} />
        <CreateComponentDialog open={createComponentDialogOpen} onClose={() => setCreateComponentDialogOpen(false)} />
        <SettingsDialog open={settingsDialogOpen} onClose={() => setSettingsDialogOpen(false)} />
        <CommandPalette
          key={commandOpen ? "cmd-open" : "cmd-closed"}
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          actions={{
            onSimulate: handleSimulate,
            onScore: handleScore,
            onSave: handleSave,
            onLoad: handleLoad,
            onStartInterview: handleStartInterview,
            onLoadReference: handleLoadReference,
            onClear: handleClearCanvas,
            onOpenSettings: () => setSettingsDialogOpen(true),
            onAskAI: handleAskAI,
            onShowGuide: () => setHowItWorksOpen(true),
          }}
        />
        <HowItWorksDialog
          open={howItWorksOpen}
          onClose={() => setHowItWorksOpen(false)}
          onPickProblem={handlePickProblem}
          onPlayWalkthrough={() => { setHowItWorksOpen(false); setWalkthroughOpen(true); }}
        />
        <Walkthrough
          open={walkthroughOpen}
          onClose={() => setWalkthroughOpen(false)}
          onPickProblem={handlePickProblem}
        />
      </div>
    </ReactFlowProvider>
  );
}
