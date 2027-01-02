"use client";

import { useState } from "react";
import { Pen, Eraser, Trash2, StickyNote, ZoomIn, ZoomOut, Expand, Lock, Unlock } from "lucide-react";
import { useReactFlow } from "@xyflow/react";
import { usePenStore, PEN_COLORS, PEN_WIDTHS } from "@/store/penStore";
import { useAppStore } from "@/store/appStore";
import { ConfirmDialog } from "@/components/dialogs/ConfirmDialog";

/**
 * Canvas toolbox, mounted in the top bar: drawing tools (pen, eraser, free
 * note) and viewport controls (zoom, fit, lock) in one box.
 */
export function PenToolbar() {
  const mode = usePenStore((s) => s.mode);
  const color = usePenStore((s) => s.color);
  const width = usePenStore((s) => s.width);
  const strokes = usePenStore((s) => s.strokes);
  const setMode = usePenStore((s) => s.setMode);
  const setColor = usePenStore((s) => s.setColor);
  const setWidth = usePenStore((s) => s.setWidth);
  const clearAll = usePenStore((s) => s.clearAll);

  const canvasLocked = useAppStore((s) => s.canvasLocked);
  const toggleCanvasLock = useAppStore((s) => s.toggleCanvasLock);

  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const [confirmOpen, setConfirmOpen] = useState(false);

  const btn = "flex h-7 w-7 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9 items-center justify-center rounded transition-colors";

  return (
    <>
    <div className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/90 p-1">
      <button
        onClick={() => setMode(mode === "pen" ? "off" : "pen")}
        className={`${btn} ${
          mode === "pen"
            ? "bg-cyan-500/20 text-cyan-700 dark:text-cyan-400"
            : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        }`}
        title="Pen (draw on canvas)"
        aria-label="Pen tool"
        aria-pressed={mode === "pen"}
      >
        <Pen className="h-3.5 w-3.5" />
      </button>
      <button
        onClick={() => setMode(mode === "eraser" ? "off" : "eraser")}
        className={`${btn} ${
          mode === "eraser"
            ? "bg-rose-500/20 text-rose-400"
            : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        }`}
        title="Eraser"
        aria-label="Eraser tool"
        aria-pressed={mode === "eraser"}
      >
        <Eraser className="h-3.5 w-3.5" />
      </button>
      <button
        onClick={() => setMode(mode === "note" ? "off" : "note")}
        className={`${btn} ${
          mode === "note"
            ? "bg-amber-500/20 text-amber-400"
            : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        }`}
        title="Note — click the canvas to place a text note"
        aria-label="Note tool"
        aria-pressed={mode === "note"}
      >
        <StickyNote className="h-3.5 w-3.5" />
      </button>

      {(mode === "pen" || mode === "eraser") && (
        <>
          <div className="mx-1 hidden h-4 w-px bg-zinc-800 md:block" />

          <div className="hidden items-center gap-1 md:flex">
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={`h-5 w-5 rounded-full border transition-transform ${
                  color === c
                    ? "scale-110 border-white"
                    : "border-zinc-700 hover:scale-105"
                }`}
                style={{ backgroundColor: c }}
                title={c}
                aria-label={`Pen color ${c}`}
              />
            ))}
          </div>

          <div className="mx-1 hidden h-4 w-px bg-zinc-800 md:block" />

          <div className="hidden items-center gap-1 md:flex">
            {PEN_WIDTHS.map((w) => (
              <button
                key={w}
                onClick={() => setWidth(w)}
                className={`flex h-5 w-5 items-center justify-center rounded transition-colors ${
                  width === w ? "bg-zinc-700" : "hover:bg-zinc-800"
                }`}
                title={`${w}px stroke width`}
                aria-label={`Stroke width ${w}px`}
              >
                <div
                  className="rounded-full bg-zinc-300"
                  style={{ width: `${Math.min(w / 2 + 2, 14)}px`, height: `${Math.min(w / 2 + 2, 14)}px` }}
                />
              </button>
            ))}
          </div>
        </>
      )}

      {strokes.length > 0 && (
        <>
          <div className="mx-1 hidden h-4 w-px bg-zinc-800 md:block" />
          <button
            onClick={() => setConfirmOpen(true)}
            className={`${btn} hidden text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 md:flex`}
            title="Clear all drawings"
            aria-label="Clear all drawings"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      {/* Viewport controls */}
      <div className="mx-1 hidden h-4 w-px bg-zinc-800 md:block" />
      <div className="hidden items-center gap-0.5 md:flex">
        <button
          onClick={() => zoomOut({ duration: 150 })}
          className={`${btn} text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200`}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => zoomIn({ duration: 150 })}
          className={`${btn} text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200`}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => fitView({ padding: 0.2, duration: 300 })}
          className={`${btn} text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200`}
          title="Fit view"
          aria-label="Fit view"
        >
          <Expand className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={toggleCanvasLock}
          className={`${btn} ${
            canvasLocked
              ? "bg-violet-500/20 text-violet-400"
              : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          }`}
          title={canvasLocked ? "Unlock canvas" : "Lock canvas (freeze pan, zoom, and dragging)"}
          aria-label={canvasLocked ? "Unlock canvas" : "Lock canvas"}
          aria-pressed={canvasLocked}
        >
          {canvasLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>

    <ConfirmDialog
      open={confirmOpen}
      title="Clear all drawings?"
      message={`This will remove ${strokes.length} drawing${strokes.length === 1 ? "" : "s"} from the canvas. This can't be undone.`}
      confirmText="Clear all"
      danger
      onConfirm={clearAll}
      onClose={() => setConfirmOpen(false)}
    />
    </>
  );
}
