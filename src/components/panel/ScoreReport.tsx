"use client";

import { motion } from "framer-motion";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { CheckCircle2, AlertCircle, ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useSimulationStore } from "@/store/simulationStore";
import type { CategoryScore, VerdictTier } from "@/types/scoring";

/** Animate a number from 0 → target over ~1s, synced with the ring sweep. */
function useCountUp(target: number, durationMs = 1000) {
  const [value, setValue] = useState(0);
  const frame = useRef<number | null>(null);
  useEffect(() => {
    // Respect reduced-motion: jump straight to the value (deferred via rAF so
    // we never call setState synchronously inside the effect body).
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let start: number | null = null;
    const tick = (t: number) => {
      if (start === null) start = t;
      const p = reduce ? 1 : Math.min((t - start) / durationMs, 1);
      // easeOut to match the ring's easing
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(target * eased));
      if (p < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [target, durationMs]);
  return value;
}

function CategorySection({ category, index = 0 }: { category: CategoryScore; index?: number }) {
  const [expanded, setExpanded] = useState(false);
  const pct = (category.score / category.maxScore) * 100;

  const barColor =
    pct >= 80 ? "bg-emerald-500" :
    pct >= 50 ? "bg-amber-500" : "bg-rose-500";

  return (
    <div className="rounded-md bg-zinc-800 px-3 py-2.5">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3 w-3 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3 w-3 text-zinc-400" />
          )}
          <span className="text-xs font-medium text-zinc-300">
            {category.category}
          </span>
        </div>
        <span className="font-mono text-xs text-zinc-400">
          {category.score}/{category.maxScore}
        </span>
      </button>

      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-700/70">
        <motion.div
          className={`h-full rounded-full ${barColor}`}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: 0.25 + index * 0.09 }}
        />
      </div>

      {expanded && (
        <div className="mt-3 space-y-1.5">
          {category.passed.map((item, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
              <span className="text-xs text-zinc-400">{item}</span>
            </div>
          ))}
          {category.feedback.map((item, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
              <span className="text-xs text-zinc-400">{item}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The single tier → presentation map. The scorer owns the thresholds and
 * emits a tier; everything a tier looks like lives here, so a color change
 * never crosses the scoring seam and the ring uses the same tier as the badge.
 */
const TIER_STYLES: Record<
  VerdictTier,
  { text: string; border: string; bg: string; ring: [string, string] }
> = {
  architect: {
    text: "text-emerald-400",
    border: "border-emerald-400/30",
    bg: "bg-emerald-400/5",
    ring: ["#059669", "#34d399"],
  },
  excellent: {
    text: "text-cyan-600 dark:text-cyan-400",
    border: "border-cyan-600/30 dark:border-cyan-400/30",
    bg: "bg-cyan-600/5 dark:bg-cyan-400/5",
    ring: ["#0891b2", "#22d3ee"],
  },
  good: {
    text: "text-blue-400",
    border: "border-blue-400/30",
    bg: "bg-blue-400/5",
    ring: ["#2563eb", "#60a5fa"],
  },
  decent: {
    text: "text-amber-400",
    border: "border-amber-400/30",
    bg: "bg-amber-400/5",
    ring: ["#d97706", "#fbbf24"],
  },
  "needs-work": {
    text: "text-rose-400",
    border: "border-rose-400/30",
    bg: "bg-rose-400/5",
    ring: ["#dc2626", "#f87171"],
  },
  empty: {
    text: "text-zinc-500",
    border: "border-zinc-500/30",
    bg: "bg-zinc-500/5",
    ring: ["#71717a", "#a1a1aa"],
  },
};

export function ScoreReport() {
  const scoreResult = useSimulationStore((s) => s.scoreResult);
  const animatedTotal = useCountUp(scoreResult?.total ?? 0);

  if (!scoreResult) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800 border border-zinc-700">
          <Trophy className="h-4 w-4 text-zinc-400" />
        </div>
        <div>
          <p className="text-xs font-medium text-zinc-300">Ready to evaluate</p>
          <p className="mt-1 max-w-[220px] text-xs text-zinc-500">
            Design your system on the canvas, then click <span className="font-medium text-cyan-600 dark:text-cyan-500">Score</span> to see how you did
          </p>
        </div>
      </div>
    );
  }

  const topImprovements = scoreResult.categories
    .flatMap((c) => c.feedback)
    .slice(0, 3);

  const tierStyles = TIER_STYLES[scoreResult.tier];

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-1 pb-8">
        {/* Overall score */}
        <div className="flex flex-col items-center gap-2 py-4">
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 15 }}
            className="relative flex items-center justify-center"
          >
            {(() => {
              const radius = 38;
              const circumference = 2 * Math.PI * radius;
              const progress = (scoreResult.total / 100) * circumference;
              // Tier-tinted gradient (base → lighter sheen) gives the ring depth
              const ring = tierStyles.ring;
              return (
                <svg width="96" height="96" className="-rotate-90">
                  <defs>
                    <linearGradient id="scoreRing" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor={ring[0]} />
                      <stop offset="100%" stopColor={ring[1]} />
                    </linearGradient>
                  </defs>
                  <circle cx="48" cy="48" r={radius} fill="none" stroke="rgb(39,39,42)" strokeWidth="6" />
                  <motion.circle
                    cx="48" cy="48" r={radius} fill="none"
                    stroke="url(#scoreRing)" strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    initial={{ strokeDashoffset: circumference }}
                    animate={{ strokeDashoffset: circumference - progress }}
                    transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
                    style={{ filter: `drop-shadow(0 0 6px ${ring[1]}66)` }}
                  />
                </svg>
              );
            })()}
            <div className="absolute flex flex-col items-center">
              <span className="font-mono text-3xl font-bold text-zinc-100 tabular-nums">
                {animatedTotal}
              </span>
              <span className="text-[11px] text-zinc-400">/ 100</span>
            </div>
          </motion.div>

          <Badge
            variant="outline"
            className={`${tierStyles.text} ${tierStyles.border} ${tierStyles.bg} px-3 py-0.5 text-xs font-semibold`}
          >
            {scoreResult.verdict}
          </Badge>

          <p className="text-center text-xs text-zinc-500">
            {scoreResult.summary}
          </p>
        </div>

        <Separator className="bg-zinc-800" />

        {/* Category breakdowns */}
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Categories
          </p>
          {scoreResult.categories.map((cat, i) => (
            <CategorySection key={cat.category} category={cat} index={i} />
          ))}
        </div>

        {/* Top improvements */}
        {topImprovements.length > 0 && (
          <>
            <Separator className="bg-zinc-800" />
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Top Improvements
              </p>
              {topImprovements.map((item, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 rounded-md bg-zinc-800 border border-zinc-700 px-2.5 py-2"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[11px] font-bold text-zinc-300">
                    {i + 1}
                  </span>
                  <span className="text-[13px] leading-relaxed text-zinc-400">{item}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </ScrollArea>
  );
}
