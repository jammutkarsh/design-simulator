"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { ComponentPalette } from "./ComponentPalette";
import { ProblemSelector } from "./ProblemSelector";
import { LearningPath } from "./LearningPath";
import { useAppStore } from "@/store/appStore";

interface SidebarProps {
  open?: boolean;
  onCreateProblem?: () => void;
  onCreateCustomComponent?: () => void;
  /** Called after a component is added from the palette (closes the mobile drawer). */
  onComponentAdded?: () => void;
  variant?: "desktop" | "mobile";
}

type LeftSection = "components" | "problems" | "learn";

const SECTION_LABELS: Record<LeftSection, string> = {
  components: "Components",
  problems: "Problems",
  learn: "Learning Path",
};

function SidebarSections({
  onCreateProblem,
  onCreateCustomComponent,
  onComponentAdded,
}: {
  onCreateProblem?: () => void;
  onCreateCustomComponent?: () => void;
  onComponentAdded?: () => void;
}) {
  const activeLeftTab = useAppStore((s) => s.activeLeftTab);
  const setActiveLeftTab = useAppStore((s) => s.setActiveLeftTab);
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* Section picker — one dropdown instead of three tabs, so the panel
          stays minimal and the current section is always visible. */}
      <div className="relative mx-2 mt-2 shrink-0">
        <button
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-zinc-100"
        >
          <span>{SECTION_LABELS[activeLeftTab]}</span>
          <ChevronDown className="h-3 w-3 text-zinc-500" />
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <div className="absolute left-0 top-full z-50 mt-1 w-full rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-lg">
              {(Object.keys(SECTION_LABELS) as LeftSection[]).map((section) => (
                <button
                  key={section}
                  onClick={() => {
                    setActiveLeftTab(section);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center px-3 py-1.5 text-left text-xs transition-colors hover:bg-zinc-800 ${
                    section === activeLeftTab
                      ? "text-cyan-600 dark:text-cyan-500"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {SECTION_LABELS[section]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="mt-2 flex-1 min-h-0 overflow-hidden">
        {activeLeftTab === "components" && (
          <ComponentPalette
            onCreateCustomComponent={onCreateCustomComponent}
            onComponentAdded={onComponentAdded}
          />
        )}
        {activeLeftTab === "problems" && <ProblemSelector onCreateProblem={onCreateProblem} />}
        {activeLeftTab === "learn" && <LearningPath />}
      </div>
    </div>
  );
}

export function Sidebar({
  open = true,
  onCreateProblem,
  onCreateCustomComponent,
  onComponentAdded,
  variant = "desktop",
}: SidebarProps) {
  if (variant === "mobile") {
    return (
      <div className="flex h-full w-full flex-col bg-zinc-900">
        <SidebarSections
          onCreateProblem={onCreateProblem}
          onCreateCustomComponent={onCreateCustomComponent}
          onComponentAdded={onComponentAdded}
        />
      </div>
    );
  }

  return (
    <aside
      className={`hidden shrink-0 flex-col border-r border-zinc-800 bg-zinc-900 overflow-hidden transition-all duration-200 md:flex ${
        open ? "w-[280px] opacity-100" : "w-0 opacity-0 border-r-0"
      }`}
      aria-hidden={!open || undefined}
      inert={!open || undefined}
    >
      <div className="flex w-[280px] flex-1 flex-col min-h-0">
        <SidebarSections
          onCreateProblem={onCreateProblem}
          onCreateCustomComponent={onCreateCustomComponent}
        />
      </div>
    </aside>
  );
}
