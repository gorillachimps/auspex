"use client";

import { cn } from "@/lib/cn";
import { stageOf, type Position } from "@/lib/dataApi";
import {
  fmtPctSigned,
  fmtUSD,
  fmtUSDSigned,
  positionCloses,
} from "@/lib/format";
import type { PositionActions } from "@/lib/usePositionActions";
import { marketLinkProps } from "./MarketLink";
import { PositionButton } from "./PositionButton";

/** The portfolio table as a stack of cards, for narrow screens. */
export function MobilePositionList({
  positions,
  listed,
  actions,
}: {
  positions: Position[];
  /** Whether Auspex has a page for this position's market. */
  listed: (p: Position) => boolean;
  actions: PositionActions;
}) {
  return (
    <div className="flex flex-col gap-2 sm:hidden">
      {positions.map((p) => {
        const pnl = fmtUSDSigned(p.cashPnl);
        const { text: closes, urgency } = positionCloses(
          p.redeemable ? null : p.endDate, // it has closed already
        );
        return (
          <div
            key={p.asset}
            className="rounded-md border border-border bg-surface/40 px-3 py-2.5"
          >
            <a {...marketLinkProps(p.slug, listed(p))} className="block">
              <div className="line-clamp-2 text-[13px] font-medium text-foreground">
                {p.title}
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1",
                    p.outcomeIndex === 0
                      ? "bg-emerald-500/15 text-emerald-200 ring-emerald-400/30"
                      : "bg-rose-500/15 text-rose-200 ring-rose-400/30",
                  )}
                >
                  {p.outcome}
                </span>
                {stageOf(p) === "won" ? (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200 ring-1 ring-amber-400/30">
                    settled
                  </span>
                ) : null}
                <span
                  className={cn(
                    "tabular ml-auto text-[10px]",
                    urgency === "urgent"
                      ? "text-rose-300"
                      : urgency === "soon"
                        ? "text-amber-300"
                        : urgency === "ended"
                          ? "text-muted-2"
                          : "text-muted",
                  )}
                >
                  {closes}
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
                <Cell
                  label="Value"
                  value={fmtUSD(p.currentValue)}
                  valueClass="text-foreground"
                />
                <Cell
                  label="P&L"
                  value={`${pnl.sign > 0 ? "+" : ""}${pnl.text}`}
                  valueClass={
                    pnl.sign > 0
                      ? "text-emerald-300"
                      : pnl.sign < 0
                        ? "text-rose-300"
                        : "text-muted"
                  }
                  hint={fmtPctSigned(p.percentPnl)}
                />
                <Cell
                  label="Shares"
                  value={p.size.toFixed(2)}
                  valueClass="text-muted"
                  hint={`avg ${p.avgPrice > 0 ? `$${p.avgPrice.toFixed(3)}` : "—"}`}
                />
              </div>
            </a>
            <PositionButton position={p} actions={actions} wide />
          </div>
        );
      })}
    </div>
  );
}

function Cell({
  label,
  value,
  hint,
  valueClass,
}: {
  label: string;
  value: string;
  hint?: string;
  valueClass: string;
}) {
  return (
    <div className="flex flex-col leading-tight">
      <span className="text-[9px] uppercase tracking-wider text-muted-2">
        {label}
      </span>
      <span className={cn("tabular font-semibold", valueClass)}>{value}</span>
      {hint ? (
        <span className="tabular text-[9px] text-muted-2">{hint}</span>
      ) : null}
    </div>
  );
}
