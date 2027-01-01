import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./safeStorage";
import {
  envMentorSettings,
  MENTOR_DEFAULTS,
  trimHistory,
  type MentorChatMessage,
  type MentorProvider,
} from "@/lib/aiMentor";

interface AiMentorState {
  provider: MentorProvider;
  baseUrl: string;
  model: string;
  /** Optional cloud API key. Empty for local servers (Ollama, LM Studio). */
  apiKey: string;
  /** Nudge mode: Socratic hints only. Off: full structured review. */
  nudgeMode: boolean;

  /**
   * Chat history. Persisted so the conversation survives design switches and
   * page reloads; `clearChat` wipes it. The design snapshot is re-attached to
   * every request, so history never binds a follow-up to an old design.
   */
  messages: MentorChatMessage[];
  streaming: boolean;
  error: string | null;

  /**
   * One-shot flag: set by "Ask AI" (command palette) and consumed by the
   * panel to auto-send the current design. Not persisted — it is an action,
   * not state.
   */
  pendingAutoReview: boolean;
  requestAutoReview: () => void;
  consumeAutoReview: () => void;

  setProvider: (provider: MentorProvider) => void;
  setBaseUrl: (baseUrl: string) => void;
  setModel: (model: string) => void;
  setApiKey: (apiKey: string) => void;
  setNudgeMode: (nudgeMode: boolean) => void;
  addMessage: (message: MentorChatMessage) => void;
  /** Append streaming deltas to the last message. */
  appendToLast: (text: string) => void;
  setStreaming: (streaming: boolean) => void;
  setError: (error: string | null) => void;
  clearChat: () => void;
}

// Build-time env (NEXT_PUBLIC_AI_*) preconfigures a deployment; falls back
// to the provider defaults everywhere else.
const envDefaults = envMentorSettings();
const initialProvider: MentorProvider = envDefaults.provider ?? "ollama";

export const useAiMentorStore = create<AiMentorState>()(
  persist(
    (set) => ({
      provider: initialProvider,
      baseUrl: envDefaults.baseUrl ?? MENTOR_DEFAULTS[initialProvider].baseUrl,
      model: envDefaults.model ?? MENTOR_DEFAULTS[initialProvider].model,
      apiKey: envDefaults.apiKey ?? "",
      nudgeMode: true,

      messages: [],
      streaming: false,
      error: null,
      pendingAutoReview: false,

      // Switching provider also resets the endpoint defaults — an Ollama URL
      // is not an LM Studio URL, and a model name rarely exists on both. The
      // API key is kept: switching away and back should not lose it.
      setProvider: (provider) =>
        set({
          provider,
          baseUrl: MENTOR_DEFAULTS[provider].baseUrl,
          model: MENTOR_DEFAULTS[provider].model,
        }),
      setBaseUrl: (baseUrl) => set({ baseUrl }),
      setModel: (model) => set({ model }),
      setApiKey: (apiKey) => set({ apiKey }),
      setNudgeMode: (nudgeMode) => set({ nudgeMode }),
      requestAutoReview: () => set({ pendingAutoReview: true }),
      consumeAutoReview: () => set({ pendingAutoReview: false }),
      addMessage: (message) =>
        set((s) => ({ messages: trimHistory([...s.messages, message]) })),
      appendToLast: (text) =>
        set((s) => {
          const messages = [...s.messages];
          const last = messages[messages.length - 1];
          if (!last || last.role !== "assistant") {
            messages.push({ role: "assistant", content: text });
          } else {
            messages[messages.length - 1] = { ...last, content: last.content + text };
          }
          return { messages };
        }),
      setStreaming: (streaming) => set({ streaming }),
      setError: (error) => set({ error }),
      clearChat: () => set({ messages: [], error: null }),
    }),
    {
      name: "systemsim-ai-mentor",
      version: 1,
      skipHydration: true,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (s) => ({
        provider: s.provider,
        baseUrl: s.baseUrl,
        model: s.model,
        apiKey: s.apiKey,
        nudgeMode: s.nudgeMode,
        messages: s.messages,
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      migrate: (state) => state as any,
      // Env wins over persisted settings: the operator's deployment config
      // takes precedence over whatever a browser saved earlier.
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<AiMentorState>;
        return { ...currentState, ...persisted, ...envMentorSettings() };
      },
    }
  )
);
