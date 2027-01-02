"use client";

import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { useInterviewStore } from "@/store/interviewStore";

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Compact in-bar interview status: step circle, elapsed time, and phase
 * title, with the essential controls. Replaces the old second-row interview
 * bar — one row of chrome for everything.
 */
export function InterviewIndicator() {
  const currentPhase = useInterviewStore((s) => s.currentPhase);
  const phases = useInterviewStore((s) => s.phases);
  const timerSeconds = useInterviewStore((s) => s.timerSeconds);
  const timerRunning = useInterviewStore((s) => s.timerRunning);
  const phaseStartTime = useInterviewStore((s) => s.phaseStartTime);
  const nextPhase = useInterviewStore((s) => s.nextPhase);
  const prevPhase = useInterviewStore((s) => s.prevPhase);
  const endInterview = useInterviewStore((s) => s.endInterview);
  const toggleTimer = useInterviewStore((s) => s.toggleTimer);

  const phase = phases[currentPhase];
  const phaseElapsed = timerSeconds - phaseStartTime;
  const targetSeconds = phase.targetMinutes * 60;

  let timeColor = "text-emerald-400";
  if (phaseElapsed > targetSeconds * 2) timeColor = "text-rose-400";
  else if (phaseElapsed > targetSeconds) timeColor = "text-amber-400";

  const smallBtn =
    "flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 disabled:pointer-events-none disabled:opacity-30";

  return (
    <div className="flex items-center gap-1.5">
      {/* Step circle */}
      <div
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-600 font-mono text-[11px] font-bold text-zinc-950"
        title={`Phase ${currentPhase + 1} of ${phases.length}: ${phase.name}`}
      >
        {currentPhase + 1}/{phases.length}
      </div>

      {/* Time — click to pause/resume */}
      <button
        onClick={toggleTimer}
        className="flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:bg-zinc-800"
        title={timerRunning ? "Pause timer" : "Resume timer"}
      >
        <span className={`whitespace-nowrap font-mono text-xs ${timeColor}`}>
          {formatTime(timerSeconds)}
        </span>
      </button>

      {/* Step title */}
      <span className="hidden max-w-[120px] truncate text-xs font-medium text-zinc-300 sm:block">
        {phase.name}
      </span>

      {/* Phase navigation — the right panel covers phases 0-3 and 5, but
          phase 4 (High-Level Design) has no panel, so these stay in the bar. */}
      <div className="hidden items-center gap-0.5 md:flex">
        <button
          onClick={prevPhase}
          disabled={currentPhase === 0}
          className={smallBtn}
          title="Previous phase"
          aria-label="Previous phase"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={nextPhase}
          disabled={currentPhase === phases.length - 1}
          className={smallBtn}
          title="Next phase"
          aria-label="Next phase"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Pause / resume */}
      <button
        onClick={toggleTimer}
        className={smallBtn}
        title={timerRunning ? "Pause timer" : "Resume timer"}
        aria-label={timerRunning ? "Pause timer" : "Resume timer"}
      >
        {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>

      {/* End */}
      <button
        onClick={endInterview}
        className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-rose-400"
        title="End interview"
        aria-label="End interview"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
