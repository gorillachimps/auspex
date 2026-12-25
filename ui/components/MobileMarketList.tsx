"use client";

import { ChevronDown, ChevronRight, Sparkle } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { familyMeta, FAMILY_TONE_CLASSES } from "@/lib/families";
import {
  fmtCoinPrice,
  fmtCompactUSD,
  fmtDaysLeft,
  fmtSignedPP,
  fmtSourceLabel,
  urgencyForEnd,
} from "@/lib/format";
import { isCloseCall } from "@/lib/priceRule";
import { outcomeName } from "@/lib/types";
import type { LiveRow } from "@/lib/useLiveOdds";
import { DeltaBar } from "./DeltaBar";
import { CLOSE_CALL_HINT, EndedTag, isTradable } from "./marketRow";
import { ExpandedRow } from "./ExpandedRow";
import { PmBar } from "./PmBar";
import { RcBar } from "./RcBar";
import { StarToggle } from "./StarToggle";

type Props = {
  /** Sorted, and cut to the rows to draw. */
  rows: LiveRow[];
  onTrade: (market: LiveRow, outcome: "yes" | "no") => void;
  /** Row to mark for a moment after a jump to it. */
  highlight: string | null;
};

export function MobileMarketList({ rows, onTrade, highlight }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <ul className="divide-y divide-border border-t border-border">
      {rows.map((r) => {
        const meta = familyMeta(r.family);
        const tone = FAMILY_TONE_CLASSES[meta.tone];
        const isOpen = expanded.has(r.id);
        const tier = urgencyForEnd(r.endDate);
        const tradable = isTradable(r);
        const change = fmtSignedPP(r.oneDayChange);
        const daysCls =
          tier === "urgent"
            ? "text-rose-300 font-medium"
            : tier === "soon"
              ? "text-amber-300"
              : tier === "ended"
                ? "text-muted-2 italic"
                : "text-muted-2";
        return (
          <li
            key={r.id}
            data-row-id={r.id}
            className={cn(
              "flex flex-col gap-2 px-4 py-3 transition-colors",
              highlight === r.id && "bg-accent/15",
            )}
          >
            <div className="flex items-start gap-2">
              <button
                type="button"
                aria-label={isOpen ? "Collapse" : "Expand"}
                onClick={() => toggle(r.id)}
                className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded text-muted-2 hover:text-foreground"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
              <StarToggle marketId={r.id} />
              <div className="min-w-0 flex-1">
                <a
                  href={`/markets/${r.slug}`}
                  className="block text-[13px] font-medium leading-snug text-foreground hover:text-accent"
                >
                  {isCloseCall(r) ? (
                    <Sparkle
                      className="mr-1 inline h-3 w-3 align-text-top text-accent"
                      role="img"
                    >
                      <title>{CLOSE_CALL_HINT}</title>
                    </Sparkle>
                  ) : null}
                  {r.question}
                </a>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide ring-1",
                      tone,
                    )}
                  >
                    {meta.short}
                  </span>
                  <EndedTag row={r} />
                </div>
              </div>
            </div>

            {/* Distance and flip score exist only for price markets. */}
            <div className={cn("grid gap-2", r.liveState === "live" && "grid-cols-2")}>
              <div>
                <CardLabel>Odds</CardLabel>
                <PmBar impliedYes={r.impliedYes} />
              </div>
              {r.liveState === "live" ? (
                <div>
                  <CardLabel>Flip score</CardLabel>
                  <RcBar rc={r.rc} />
                </div>
              ) : null}
            </div>

            {r.liveState === "live" ? (
              <div>
                <CardLabel>Distance</CardLabel>
                <DeltaBar row={r} />
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
              <span>{fmtSourceLabel(r.source, r.pair)}</span>
              {r.liveState === "live" && r.currentValue != null ? (
                <span className="tabular text-foreground">
                  {fmtCoinPrice(r.currentValue)}
                </span>
              ) : null}
              <span className={cn("tabular", daysCls)}>
                {fmtDaysLeft(r.endDate)}
              </span>
              {change ? (
                <span
                  className={cn(
                    "tabular",
                    change.sign > 0
                      ? "text-emerald-300"
                      : change.sign < 0
                        ? "text-rose-300"
                        : "text-muted",
                  )}
                >
                  {change.sign > 0 ? "▲" : change.sign < 0 ? "▼" : ""}{" "}
                  {change.text}
                </span>
              ) : null}
              {r.liquidity != null && r.liquidity > 0 ? (
                <span
                  className={cn(
                    "tabular",
                    r.liquidity >= 10_000
                      ? "text-accent"
                      : r.liquidity >= 1_000
                        ? "text-foreground"
                        : "text-muted-2",
                  )}
                  title="Depth — how much you could trade near the current price"
                >
                  {fmtCompactUSD(r.liquidity)} depth
                </span>
              ) : null}
              <span className="ml-auto tabular">
                {fmtCompactUSD(r.volume24h)}
              </span>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={!tradable}
                onClick={() => onTrade(r, "yes")}
                className="flex-1 rounded-md border border-emerald-400/30 bg-emerald-500/5 px-2 py-1.5 text-[12px] font-semibold text-emerald-300 hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {outcomeName(r, "yes")}
              </button>
              <button
                type="button"
                disabled={!tradable}
                onClick={() => onTrade(r, "no")}
                className="flex-1 rounded-md border border-rose-400/30 bg-rose-500/5 px-2 py-1.5 text-[12px] font-semibold text-rose-300 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {outcomeName(r, "no")}
              </button>
            </div>

            {isOpen ? (
              <table className="mt-1 w-full">
                <tbody>
                  <ExpandedRow row={r} colSpan={1} />
                </tbody>
              </table>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-0.5 text-[10px] uppercase tracking-wider text-muted-2">
      {children}
    </div>
  );
}
