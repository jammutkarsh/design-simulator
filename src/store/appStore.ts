import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./safeStorage";

export type ToastType = "success" | "error" | "info";
export type Theme = "dark" | "light";

interface ToastData {
  message: string;
  type: ToastType;
}

/** Apply the theme by toggling the `dark` class on <html> (Tailwind dark variant). */
export function applyThemeClass(theme: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

interface AppState {
  selectedProblemId: string;
  theme: Theme;
  leftSidebarOpen: boolean;
  rightPanelOpen: boolean;
  /** Show per-node runtime detail (qps, utilization bar, health dot) on canvas nodes. */
  nodeDetailsVisible: boolean;
  /** Lock the canvas viewport: no pan, zoom, drag, or selection changes. */
  canvasLocked: boolean;
  /** Show the Cost section in the right panel. Off by default — bill
   *  estimates are a distraction while learning; instance types still drive
   *  capacity whether or not the cost report is visible. */
  costEnabled: boolean;
  /** Show the Capacity section in the right panel. Off by default — capacity
   *  math is already shown per node in the Props panel. */
  capacityEnabled: boolean;
  activeLeftTab: "components" | "problems" | "learn";
  activeRightTab: "properties" | "simulation" | "score" | "capacity" | "cost" | "tradeoffs" | "ai-mentor";
  toast: ToastData | null;
  /**
   * Deployment region. Drives availability warnings in the palette and on
   * nodes, and scales the cost estimate by that region's price multiplier.
   * Deliberately does NOT affect simulation or scoring.
   */
  region: string;

  setSelectedProblem: (id: string) => void;
  setRegion: (region: string) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  toggleLeftSidebar: () => void;
  toggleRightPanel: () => void;
  toggleNodeDetails: () => void;
  setNodeDetailsVisible: (visible: boolean) => void;
  toggleCanvasLock: () => void;
  setCostEnabled: (enabled: boolean) => void;
  setCapacityEnabled: (enabled: boolean) => void;
  setLeftSidebarOpen: (open: boolean) => void;
  setActiveLeftTab: (tab: AppState["activeLeftTab"]) => void;
  setActiveRightTab: (tab: AppState["activeRightTab"]) => void;
  showToast: (message: string, type: ToastType) => void;
  clearToast: () => void;
}

// Single owner of the toast auto-dismiss timer (4s). showToast resets it,
// clearToast cancels it — no other code should schedule toast dismissal.
let toastTimeoutId: ReturnType<typeof setTimeout> | null = null;

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      selectedProblemId: "url-shortener",
      theme: "dark",
      leftSidebarOpen: false,
      rightPanelOpen: true,
      nodeDetailsVisible: false,
      canvasLocked: false,
      costEnabled: false,
      capacityEnabled: false,
      activeLeftTab: "components",
      activeRightTab: "properties",
      toast: null,
      region: "us-east-1",

      setSelectedProblem: (id) => set({ selectedProblemId: id }),
      setRegion: (region) => set({ region }),
      setTheme: (theme) => {
        applyThemeClass(theme);
        set({ theme });
      },
      toggleTheme: () =>
        set((s) => {
          const theme: Theme = s.theme === "dark" ? "light" : "dark";
          applyThemeClass(theme);
          return { theme };
        }),
      toggleLeftSidebar: () =>
        set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),
      toggleRightPanel: () =>
        set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
      toggleNodeDetails: () =>
        set((s) => ({ nodeDetailsVisible: !s.nodeDetailsVisible })),
      toggleCanvasLock: () => set((s) => ({ canvasLocked: !s.canvasLocked })),
      setCostEnabled: (costEnabled) => set({ costEnabled }),
      setCapacityEnabled: (capacityEnabled) => set({ capacityEnabled }),
      setNodeDetailsVisible: (visible) => set({ nodeDetailsVisible: visible }),
      setLeftSidebarOpen: (open) => set({ leftSidebarOpen: open }),
      setActiveLeftTab: (tab) => set({ activeLeftTab: tab }),
      setActiveRightTab: (tab) => set({ activeRightTab: tab }),
      showToast: (message, type) => {
        if (toastTimeoutId !== null) {
          clearTimeout(toastTimeoutId);
        }
        set({ toast: { message, type } });
        toastTimeoutId = setTimeout(() => {
          set({ toast: null });
          toastTimeoutId = null;
        }, 4000);
      },
      clearToast: () => {
        if (toastTimeoutId !== null) {
          clearTimeout(toastTimeoutId);
          toastTimeoutId = null;
        }
        set({ toast: null });
      },
    }),
    {
      name: "systemsim-app",
      version: 1,
      skipHydration: true,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (state) => ({
        selectedProblemId: state.selectedProblemId,
        theme: state.theme,
        nodeDetailsVisible: state.nodeDetailsVisible,
        region: state.region,
        costEnabled: state.costEnabled,
        capacityEnabled: state.capacityEnabled,
        // Persisted so picking a problem or learning-path entry never dumps
        // the user back on the Components section after a reload.
        activeLeftTab: state.activeLeftTab,
      }),
      // Apply the persisted theme to <html> as soon as the store rehydrates.
      onRehydrateStorage: () => (state) => {
        if (state?.theme) applyThemeClass(state.theme);
      },
    }
  )
);
