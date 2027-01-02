import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { SimulationConfig } from "@/types/simulation";
import type { ScoreResult } from "@/types/scoring";
import type { TickResult } from "@/engine/ticks";
import { safeLocalStorage } from "./safeStorage";

interface SimulationState {
  isRunning: boolean;
  config: SimulationConfig;
  /** 0..1 — assumed average load as a share of simulated peak (cost only). */
  avgLoadFactor: number;
  /** Always a ticked result — the app runs the ticked engine exclusively. */
  result: TickResult | null;
  scoreResult: ScoreResult | null;
  showScore: boolean;

  setRunning: (running: boolean) => void;
  setConfig: (config: Partial<SimulationConfig>) => void;
  setAvgLoadFactor: (factor: number) => void;
  setResult: (result: TickResult | null) => void;
  setScoreResult: (result: ScoreResult | null) => void;
  setShowScore: (show: boolean) => void;
  /** Clear stale metrics/score — the CONFIG is deliberately kept. */
  clearResults: () => void;
  /** Full reset (config included) — only when the whole context changes. */
  reset: () => void;
}

const defaultConfig: SimulationConfig = {
  requestsPerSec: 10000,
  scenario: "steady",
  autoscaling: false,
  retryRate: 0,
  // Read-heavy by default; overridden from the selected problem's
  // readsPerSec / writesPerSec when one is chosen.
  readRatio: 0.9,
};

export const useSimulationStore = create<SimulationState>()(
  persist(
    (set) => ({
      isRunning: false,
      config: defaultConfig,
      avgLoadFactor: 1,
      result: null,
      scoreResult: null,
      showScore: false,

      setRunning: (running) => set({ isRunning: running }),
      setConfig: (config) =>
        set((s) => ({ config: { ...s.config, ...config } })),
      setAvgLoadFactor: (avgLoadFactor) => set({ avgLoadFactor }),
      setResult: (result) => set({ result }),
      setScoreResult: (result) => set({ scoreResult: result }),
      setShowScore: (show) => set({ showScore: show }),
      clearResults: () =>
        set({ result: null, scoreResult: null, showScore: false }),
      reset: () =>
        set({
          isRunning: false,
          config: defaultConfig,
          avgLoadFactor: 1,
          result: null,
          scoreResult: null,
          showScore: false,
        }),
    }),
    {
      name: "systemsim-simulation",
      version: 1,
      skipHydration: true,
      storage: createJSONStorage(() => safeLocalStorage),
      // The user's last load settings survive reloads; metrics do not.
      partialize: (s) => ({ config: s.config, avgLoadFactor: s.avgLoadFactor }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      migrate: (state) => state as any,
    }
  )
);
