"use client";

import { cn } from "@/lib/cn";
import { useMarketTrades } from "@/lib/useMarketTrades";
import { fmtAgoUnixMs, fmtShares } from "@/lib/format";
import { outcomeName, type TableRow } from "@/lib/types";

const fmtAge = fmtAgoUnixMs;
const fmtSize = fmtShares;

const MAX_ITEMS = 20;

type Props = {
  conditionId: string | null;
  tokenYes: string | null;
  tokenNo: string | null;
  /** Names of the outcomes when they aren't Yes and No. */
  outcomes?: TableRow["outcomes"];
};

/** The latest fills of this market, both outcomes: what traded before the page
 *  opened, then new fills as they happen. */
export function RecentTradesView({
  conditionId,
  tokenYes,
  tokenNo,
  outcomes,
}: Props) {
  const market = useMarketTrades({ conditionId, tokenYes, tokenNo });
  const trades = market.trades.slice(0, MAX_ITEMS);

  if (!tokenYes && !tokenNo) return null;

  return (
    <section className="rounded-md border border-border bg-surface/40 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
          Recent trades
        </h2>
        <span className="text-[11px] text-muted-2">
          {trades.length > 0 ? `last ${trades.length}` : ""}
        </span>
      </div>
      {trades.length === 0 ? (
        <p className="text-[12px] text-muted-2">
          {market.loading
            ? "Loading trades…"
            : market.error
              ? "Couldn't load earlier trades. New ones will appear here as they happen."
              : "No trades yet. New ones will appear here as they happen."}
        </p>
      ) : (
        <div className="overflow-hidden rounded border border-border/60 bg-background/40">
          <div className="grid grid-cols-[1fr_1fr_1fr_1fr_64px] gap-2 border-b border-border/60 px-3 py-1 text-[10px] uppercase tracking-wider text-muted-2">
            <span>Time</span>
            <span>Side</span>
            <span className="text-right">Price</span>
            <span className="text-right">Shares</span>
            <span className="text-right">USDC</span>
          </div>
          <div className="max-h-72 overflow-y-auto scrollbar-thin">
            {trades.map((t) => {
              const bullish =
                (t.side === "BUY" && t.outcome === "yes") ||
                (t.side === "SELL" && t.outcome === "no");
              const tone = bullish ? "text-emerald-300" : "text-rose-300";
              return (
                <div
                  key={t.id}
                  className="grid grid-cols-[1fr_1fr_1fr_1fr_64px] gap-2 px-3 py-1 text-[12px] hover:bg-surface/40"
                >
                  <span
                    className="tabular text-muted-2"
                    title={new Date(t.timestampMs).toLocaleString()}
                  >
                    {fmtAge(t.timestampMs)}
                  </span>
                  <span
                    className={cn(
                      "inline-flex w-fit items-center gap-1 text-[10px] font-bold uppercase tracking-wider",
                      tone,
                    )}
                  >
                    {t.side} {outcomeName({ outcomes }, t.outcome)}
                  </span>
                  <span className="tabular text-right text-foreground/90">
                    ${t.price.toFixed(3)}
                  </span>
                  <span className="tabular text-right text-muted">
                    {fmtSize(t.size)}
                  </span>
                  <span className="tabular text-right text-foreground/85">
                    ${t.notionalUsd.toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

