import { getStroke } from "perfect-freehand";

/**
 * Pen stroke geometry: the freehand outline and the path a stroke renders as.
 *
 * These builders used to be copy-pasted between the canvas overlay and the PNG
 * exporter — the exporter's comment literally said "mirrors PenOverlay" — so a
 * pen-feel change on screen silently diverged from what the export drew. One
 * module owns the shape of a stroke; both render paths consume it.
 */

export const FREEHAND_OPTIONS = {
  thinning: 0.5,
  smoothing: 0.55,
  streamline: 0.55,
  simulatePressure: true,
} as const;

function computeOutline(points: [number, number][], size: number, last: boolean): number[][] {
  return getStroke(points, {
    size,
    ...FREEHAND_OPTIONS,
    last,
  }) as number[][];
}

/** A perfect-freehand outline polygon as an SVG path string. */
export function outlineToPath(outline: number[][]): string {
  if (outline.length === 0) return "";
  const d: (string | number)[] = ["M", outline[0][0], outline[0][1], "Q"];
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    d.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  d.push("Z");
  return d.join(" ");
}

/** SVG path of a finished stroke (`last: true` — the cap is closed). */
export function strokeToPath(points: [number, number][], size: number): string {
  return outlineToPath(computeOutline(points, size, true));
}

/** SVG path of a stroke while drawing (`last: false` — the cap stays open). */
export function liveStrokeToPath(points: [number, number][], size: number): string {
  return outlineToPath(computeOutline(points, size, false));
}
