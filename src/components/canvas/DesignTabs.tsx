"use client";

import { Plus, X } from "lucide-react";
import { useCanvasStore } from "@/store/canvasStore";
import { useAppStore } from "@/store/appStore";

/**
 * Design tabs — every design is a named tab, like files in a text editor.
 * The auto-opened reference solution gets a REF badge; designs can be closed,
 * and "+" starts a new design for the current problem.
 */
export function DesignTabs() {
  const tabs = useCanvasStore((s) => s.tabs);
  const activeTabId = useCanvasStore((s) => s.activeTabId);
  const switchTab = useCanvasStore((s) => s.switchTab);
  const closeTab = useCanvasStore((s) => s.closeTab);
  const newDesignTab = useCanvasStore((s) => s.newDesignTab);
  const selectedProblemId = useAppStore((s) => s.selectedProblemId);

  return (
    <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-zinc-800 bg-zinc-950 px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const isRef = tab.id.startsWith("ref-");
        const isActive = tab.id === activeTabId;
        // Every tab closes — references, saved designs, and My Design alike —
        // except the very last one: a canvas with no tab is nowhere to draw.
        const closable = tabs.length > 1;
        return (
          <div
            key={tab.id}
            className={`group flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] transition-colors ${
              isActive
                ? "bg-zinc-800 text-zinc-100"
                : "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300"
            }`}
            onClick={() => switchTab(tab.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                switchTab(tab.id);
              }
            }}
          >
            <span className="max-w-[160px] truncate">{tab.label}</span>
            {isRef && (
              <span className="rounded bg-cyan-500/10 px-1 py-0.5 text-[10px] font-medium text-cyan-600 dark:text-cyan-400">
                REF
              </span>
            )}
            {closable && (
              <button
                type="button"
                aria-label={`Close ${tab.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className="ml-0.5 flex h-4 w-4 items-center justify-center rounded opacity-60 transition-opacity hover:bg-zinc-700 focus-visible:opacity-100 group-focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => newDesignTab(selectedProblemId)}
        className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
        title="New design"
        aria-label="New design"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
