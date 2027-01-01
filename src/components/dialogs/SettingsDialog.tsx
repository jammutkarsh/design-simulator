"use client";

import { X, Sun, Moon, Gauge, Globe, Keyboard } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { AWS_REGIONS } from "@/data/regionAvailability";
import { ModalShell } from "./ModalShell";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; action: string }> = [
  { keys: "⌘ ↵", action: "Run simulation" },
  { keys: "⌘ S", action: "Save design" },
  { keys: "⌘ ⇧ S", action: "Score design" },
  { keys: "⌘ O", action: "Load design" },
  { keys: "⌘ Z", action: "Undo" },
  { keys: "⌘ ⇧ Z", action: "Redo" },
  { keys: "⌘ E", action: "Export as PNG" },
  { keys: "⌘ K", action: "Command palette" },
  { keys: "⌫", action: "Delete selected node/edge" },
  { keys: "Esc", action: "Deselect" },
];

const switchTrack =
  "relative h-3.5 w-6 shrink-0 rounded-full transition-colors";
const switchThumb =
  "absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-[left] duration-150";

/**
 * Dedicated settings surface. Houses the preferences that used to clutter the
 * top bar: theme, deployment region, and the node-details view toggle, plus a
 * keyboard-shortcut reference.
 */
export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const region = useAppStore((s) => s.region);
  const setRegion = useAppStore((s) => s.setRegion);
  const nodeDetailsVisible = useAppStore((s) => s.nodeDetailsVisible);
  const toggleNodeDetails = useAppStore((s) => s.toggleNodeDetails);
  const costEnabled = useAppStore((s) => s.costEnabled);
  const setCostEnabled = useAppStore((s) => s.setCostEnabled);
  const capacityEnabled = useAppStore((s) => s.capacityEnabled);
  const setCapacityEnabled = useAppStore((s) => s.setCapacityEnabled);

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      ariaLabel="Settings"
      panelClassName="max-w-md"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
        <h2 className="text-sm font-semibold text-zinc-100">Settings</h2>
        <button
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
          aria-label="Close settings"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 p-4">
        {/* Theme */}
        <section>
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            {theme === "dark" ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
            Theme
          </p>
          <div className="flex gap-1.5">
            {(["dark", "light"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTheme(t)}
                aria-pressed={theme === t}
                className={`flex-1 rounded-md border px-2.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                  theme === t
                    ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-300"
                    : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-300"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </section>

        {/* Region */}
        <section>
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <Globe className="h-3 w-3" />
            Deployment region
          </p>
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            aria-label="Deployment region"
            className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/50"
          >
            {AWS_REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} — {r.label}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            Flags services unavailable there and scales the cost estimate.
            Simulation and scoring are unaffected.
          </p>
        </section>

        {/* Node details */}
        <section>
          <button
            onClick={toggleNodeDetails}
            role="switch"
            aria-checked={nodeDetailsVisible}
            className="flex w-full items-center gap-2.5 text-left"
          >
            <Gauge className="h-3.5 w-3.5 text-zinc-400" />
            <span className="flex-1">
              <span className="block text-xs font-medium text-zinc-200">Node details</span>
              <span className="block text-[11px] text-zinc-500">
                Show utilization bars and health dots during simulation
              </span>
            </span>
            <span className={`${switchTrack} ${nodeDetailsVisible ? "bg-cyan-500" : "bg-zinc-700"}`}>
              <span
                className={`${switchThumb} ${nodeDetailsVisible ? "left-[13px]" : "left-0.5"}`}
              />
            </span>
          </button>
        </section>

        {/* Capacity calculator */}
        <section>
          <button
            onClick={() => setCapacityEnabled(!capacityEnabled)}
            role="switch"
            aria-checked={capacityEnabled}
            className="flex w-full items-center gap-2.5 text-left"
          >
            <Gauge className="h-3.5 w-3.5 text-zinc-400" />
            <span className="flex-1">
              <span className="block text-xs font-medium text-zinc-200">Capacity calculator</span>
              <span className="block text-[11px] text-zinc-500">
                Show the Capacity section in the right panel. The per-node
                capacity arithmetic is already visible in Props.
              </span>
            </span>
            <span className={`${switchTrack} ${capacityEnabled ? "bg-cyan-500" : "bg-zinc-700"}`}>
              <span
                className={`${switchThumb} ${capacityEnabled ? "left-[13px]" : "left-0.5"}`}
              />
            </span>
          </button>
        </section>

        {/* Cost estimation */}
        <section>
          <button
            onClick={() => setCostEnabled(!costEnabled)}
            role="switch"
            aria-checked={costEnabled}
            className="flex w-full items-center gap-2.5 text-left"
          >
            <Gauge className="h-3.5 w-3.5 text-zinc-400" />
            <span className="flex-1">
              <span className="block text-xs font-medium text-zinc-200">Cost estimation</span>
              <span className="block text-[11px] text-zinc-500">
                Show the Cost section in the right panel. Instance types always
                drive capacity (RPS) — this only toggles the bill estimate.
              </span>
            </span>
            <span className={`${switchTrack} ${costEnabled ? "bg-cyan-500" : "bg-zinc-700"}`}>
              <span
                className={`${switchThumb} ${costEnabled ? "left-[13px]" : "left-0.5"}`}
              />
            </span>
          </button>
        </section>

        {/* Keyboard shortcuts */}
        <section>
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <Keyboard className="h-3 w-3" />
            Keyboard shortcuts
          </p>
          <div className="space-y-1">
            {SHORTCUTS.map((s) => (
              <div key={s.keys} className="flex items-center justify-between py-0.5">
                <span className="text-xs text-zinc-400">{s.action}</span>
                <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
                  {s.keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      </div>
    </ModalShell>
  );
}
