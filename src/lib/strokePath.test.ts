import { describe, it, expect } from "vitest";
import {
  FREEHAND_OPTIONS,
  liveStrokeToPath,
  outlineToPath,
  strokeToPath,
} from "@/lib/strokePath";

const stroke = (): [number, number][] => [
  [0, 0],
  [10, 10],
  [20, 5],
];

describe("outlineToPath", () => {
  it("returns an empty string for an empty outline", () => {
    expect(outlineToPath([])).toBe("");
  });

  it("starts at the first point and closes the shape", () => {
    const path = outlineToPath([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    expect(path.startsWith("M 0 0")).toBe(true);
    expect(path.endsWith("Z")).toBe(true);
  });
});

describe("stroke path builders", () => {
  it("renders a finished stroke and a live stroke as SVG paths", () => {
    const finished = strokeToPath(stroke(), 4);
    const live = liveStrokeToPath(stroke(), 4);
    expect(finished.startsWith("M")).toBe(true);
    expect(finished.endsWith("Z")).toBe(true);
    expect(live.startsWith("M")).toBe(true);
    expect(live).not.toBe(finished); // open vs closed cap
  });

  it("pins the freehand feel so the exporter never diverges from the screen", () => {
    expect(FREEHAND_OPTIONS).toEqual({
      thinning: 0.5,
      smoothing: 0.55,
      streamline: 0.55,
      simulatePressure: true,
    });
  });
});
