import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Compact number formatting: 999 -> "999", 1000 -> "1k", 1_000_000 -> "1M". */
export function formatCompact(q: number): string {
  if (!Number.isFinite(q)) return "∞";
  if (q >= 1e9) return trimZero(q / 1e9) + "B";
  if (q >= 1e6) return trimZero(q / 1e6) + "M";
  if (q >= 1e3) return trimZero(q / 1e3) + "k";
  return String(Math.round(q));
}

/** Capacity formatting — compact numbers, retained under the name callers use. */
export const formatQPS = formatCompact;

function trimZero(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

