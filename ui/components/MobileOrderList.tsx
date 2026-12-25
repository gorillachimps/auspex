"use client";

import { Loader2, X } from "lucide-react";
import type { OpenOrder } from "@polymarket/clob-client-v2";
import { cn } from "@/lib/cn";
import { fmtAgoUnixWithSuffix, fmtPrice, fmtShares, fmtUSD } from "@/lib/format";
import type { MarketName } from "@/lib/useMarketNames";
import { MarketLink } from "./MarketLink";

/** The open orders table as a stack of cards, for narrow screens. */
export function MobileOrderList({
  orders,
  names,
  cancelling,
  onCancel,
}: {
  orders: OpenOrder[];
  names: Record<string, MarketName>;
  /** IDs of the orders being cancelled right now. */
  cancelling: Set<string>;
  onCancel: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:hidden">
      {orders.map((o) => {
        const market = names[o.asset_id];
        const price = Number(o.price);
        const size = Number(o.original_size);
        const busy = cancelling.has(o.id);
        return (
          <div
            key={o.id}
            className="rounded-md border border-border bg-surface/40 px-3 py-2.5"
          >
            <MarketLink
              slug={market?.slug}
              title={market?.question ?? `Token ${o.asset_id.slice(0, 10)}…`}
              listed={market?.listed ?? false}
              className="line-clamp-2 text-[13px] font-medium text-foreground"
            />
            <div className="mt-1 flex items-center gap-1.5 text-[11px]">
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1",
                  o.side.toUpperCase() === "BUY"
                    ? "bg-emerald-500/15 text-emerald-200 ring-emerald-400/30"
                    : "bg-rose-500/15 text-rose-200 ring-rose-400/30",
                )}
              >
                {o.side}
              </span>
              <span className="text-muted">{o.outcome}</span>
              <span className="tabular ml-auto text-[10px] text-muted-2">
                {fmtAgoUnixWithSuffix(o.created_at)}
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
              <Cell label="Price" value={fmtPrice(price)} />
              <Cell
                label="Filled"
                value={`${fmtShares(Number(o.size_matched))} of ${fmtShares(size)}`}
              />
              <Cell label="Worth" value={fmtUSD(price * size)} />
            </div>
            <button
              type="button"
              onClick={() => onCancel(o.id)}
              disabled={busy}
              className="mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-1.5 text-[12px] font-semibold text-foreground hover:bg-surface-2 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <X className="h-3 w-3" aria-hidden="true" />
              )}
              Cancel order
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col leading-tight">
      <span className="text-[9px] uppercase tracking-wider text-muted-2">
        {label}
      </span>
      <span className="tabular font-semibold text-foreground">{value}</span>
    </div>
  );
}
