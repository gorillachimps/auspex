"use client";

import { useState } from "react";
import { countText, stageOf, type Position } from "@/lib/dataApi";
import { cn } from "@/lib/cn";
import { fmtCents, fmtShares, fmtUSDSignedText } from "@/lib/format";
import { useMarketLookup } from "@/lib/useMarketLookup";
import { MarketLink } from "./MarketLink";
import { EmptyState } from "./ui/EmptyState";
import { LoadingState } from "./ui/LoadingState";

const fmtSignedUSD = fmtUSDSignedText;

/** Some wallets hold more than a thousand positions. */
const SHOWN_AT_FIRST = 100;

type Props = {
  positions: Position[] | null;
  loading: boolean;
  error: string | null;
};

/**
 * Read-only positions table for a tracked wallet, largest value first. Leaves
 * out positions that settled at zero: a wallet keeps those forever.
 */
export function WalletPositionsView({ positions, loading, error }: Props) {
  const [showAll, setShowAll] = useState(false);
  const held = (positions ?? [])
    .filter((p) => stageOf(p) !== "done")
    .sort((a, b) => b.currentValue - a.currentValue);
  const shown = showAll ? held : held.slice(0, SHOWN_AT_FIRST);
  const pages = useMarketLookup(shown.map((p) => p.asset));

  if (error && positions == null) {
    return (
      <EmptyState
        compact
        title="Couldn't load positions"
        body={error}
        tone="error"
      />
    );
  }
  if (positions == null) {
    return <LoadingState variant="panel" compact title="Loading positions…" />;
  }
  if (held.length === 0) {
    return (
      <EmptyState
        compact
        title="No open positions"
        body="This wallet doesn't have any open Polymarket positions."
      />
    );
  }

  return (
    <section className="overflow-hidden rounded-md border border-border bg-surface/40">
      <table className="w-full text-[12px]">
        <thead className="bg-surface-2/40 text-[10px] uppercase tracking-wider text-muted-2">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Market</th>
            <th className="px-2 py-2 text-left font-semibold">Outcome</th>
            <th className="px-2 py-2 text-right font-semibold">Shares</th>
            <th className="px-2 py-2 text-right font-semibold">Avg entry</th>
            <th className="px-2 py-2 text-right font-semibold">Current</th>
            <th className="px-3 py-2 text-right font-semibold">P&L</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => {
            const pnlSign =
              p.cashPnl > 0.005 ? 1 : p.cashPnl < -0.005 ? -1 : 0;
            return (
              <tr
                key={`${p.conditionId}-${p.outcomeIndex}`}
                className="border-t border-border/60 hover:bg-surface-2/30"
              >
                <td className="max-w-[360px] truncate px-3 py-2 text-foreground">
                  <MarketLink
                    slug={p.slug}
                    title={p.title}
                    listed={p.asset in pages}
                  />
                </td>
                <td className="px-2 py-2">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                      p.outcomeIndex === 0
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300",
                    )}
                  >
                    {p.outcome}
                  </span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {fmtShares(p.size)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted">
                  {fmtCents(p.avgPrice)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {fmtCents(p.curPrice)}
                </td>
                <td
                  className={cn(
                    "px-3 py-2 text-right tabular-nums",
                    pnlSign > 0
                      ? "text-emerald-300"
                      : pnlSign < 0
                        ? "text-rose-300"
                        : "text-muted",
                  )}
                >
                  {fmtSignedUSD(p.cashPnl)}
                  <span className="ml-1 text-[10px] text-muted-2">
                    {p.percentPnl > 0 ? "+" : ""}
                    {p.percentPnl.toFixed(1)}%
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {shown.length < held.length ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="w-full border-t border-border/60 px-3 py-2 text-[12px] font-medium text-accent hover:bg-surface-2/40"
        >
          Show all {countText(positions, (p) => stageOf(p) !== "done")} positions
        </button>
      ) : null}
      {loading ? (
        <div className="border-t border-border/60 bg-surface-2/30 px-3 py-1.5 text-[10px] text-muted-2">
          Refreshing…
        </div>
      ) : null}
    </section>
  );
}

