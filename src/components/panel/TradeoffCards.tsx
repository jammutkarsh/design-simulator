"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Link2 } from "lucide-react";
import { TRADEOFF_CARDS, type TradeoffCard } from "@/data/tradeoffCards";
import { relevantTradeoffs } from "@/lib/tradeoffRelevance";
import { useCanvasStore } from "@/store/canvasStore";

function CardBody({ card }: { card: TradeoffCard }) {
  return (
    <div className="border-t border-zinc-700 px-2.5 py-2.5 space-y-3">
      {/* Side-by-side options. min-w-0 lets the grid tracks shrink
          (grid items default to min-width:auto), and break-words
          wraps long option names so nothing overflows the panel. */}
      <div className="grid grid-cols-2 gap-2">
        {/* Option A */}
        <div className="min-w-0 space-y-1.5">
          <p className="break-words text-[11px] font-semibold text-cyan-600 dark:text-cyan-400">
            {card.optionA.name}
          </p>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-500">
              Pros
            </p>
            <ul className="mt-0.5 space-y-0.5">
              {card.optionA.pros.map((pro, i) => (
                <li key={i} className="break-words text-[11px] leading-tight text-zinc-400">
                  + {pro}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-rose-500">
              Cons
            </p>
            <ul className="mt-0.5 space-y-0.5">
              {card.optionA.cons.map((con, i) => (
                <li key={i} className="break-words text-[11px] leading-tight text-zinc-500">
                  - {con}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Option B */}
        <div className="min-w-0 space-y-1.5">
          <p className="break-words text-[11px] font-semibold text-purple-400">
            {card.optionB.name}
          </p>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-500">
              Pros
            </p>
            <ul className="mt-0.5 space-y-0.5">
              {card.optionB.pros.map((pro, i) => (
                <li key={i} className="break-words text-[11px] leading-tight text-zinc-400">
                  + {pro}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-rose-500">
              Cons
            </p>
            <ul className="mt-0.5 space-y-0.5">
              {card.optionB.cons.map((con, i) => (
                <li key={i} className="break-words text-[11px] leading-tight text-zinc-500">
                  - {con}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* When to choose */}
      <div className="space-y-1.5 border-t border-zinc-700 pt-2">
        <div>
          <p className="text-[11px] font-medium text-cyan-600 dark:text-cyan-500">
            Choose {card.optionA.name} when:
          </p>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            {card.whenToChooseA}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-purple-500">
            Choose {card.optionB.name} when:
          </p>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            {card.whenToChooseB}
          </p>
        </div>
      </div>
    </div>
  );
}

function CardItem({
  card,
  triggers,
  isOpen,
  onToggle,
}: {
  card: TradeoffCard;
  triggers?: string[];
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className={`overflow-hidden rounded-md border bg-zinc-800 ${
        triggers ? "border-cyan-500/40" : "border-zinc-700"
      }`}
    >
      <button
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
      >
        {isOpen ? (
          <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500" />
        )}
        <span className="flex-1 text-xs font-medium text-zinc-300">
          {card.title}
        </span>
      </button>

      {triggers && (
        <p className="flex items-center gap-1 border-t border-cyan-500/20 bg-cyan-500/5 px-2.5 py-1 text-[11px] text-cyan-700 dark:text-cyan-400">
          <Link2 className="h-3 w-3 shrink-0" />
          <span className="min-w-0 truncate">Relevant because of: {triggers.join(", ")}</span>
        </p>
      )}

      {isOpen && <CardBody card={card} />}
    </div>
  );
}

export function TradeoffCards() {
  const nodes = useCanvasStore((s) => s.nodes);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const toggle = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  // Relevance comes from the design on the canvas: cards whose architectural
  // roles match components actually placed, each linked to its triggers.
  const components = nodes
    .filter((n) => n.type === "component" && n.data)
    .map((n) => ({
      componentId: String(n.data.componentId),
      label: String(n.data.label ?? n.id),
    }));
  const relevant = relevantTradeoffs(TRADEOFF_CARDS, components);
  const relevantIds = new Set(relevant.map((r) => r.card.id));
  const rest = TRADEOFF_CARDS.filter((c) => !relevantIds.has(c.id));

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        Relevant to your design
      </p>

      {relevant.length === 0 ? (
        <p className="text-xs leading-relaxed text-zinc-500">
          Nothing yet — place components on the canvas and the trade-offs
          relevant to them will appear here, linked to what you built.
        </p>
      ) : (
        <div className="space-y-1.5">
          {relevant.map(({ card, triggers }) => (
            <CardItem
              key={card.id}
              card={card}
              triggers={triggers}
              isOpen={expandedId === card.id}
              onToggle={() => toggle(card.id)}
            />
          ))}
        </div>
      )}

      {/* The generic catalog stays, collapsed by default */}
      <button
        onClick={() => setShowAll((v) => !v)}
        className="flex w-full items-center gap-1.5 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-300"
      >
        {showAll ? (
          <ChevronDown className="h-3 w-3" />
        ) : (
          <ChevronRight className="h-3 w-3" />
        )}
        All reference cards ({rest.length})
      </button>

      {showAll && (
        <div className="space-y-1.5">
          {rest.map((card) => (
            <CardItem
              key={card.id}
              card={card}
              isOpen={expandedId === card.id}
              onToggle={() => toggle(card.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
