"use client";

import { useMemo, useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { cn } from "@/lib/cn";
import { stageOf, type Position } from "@/lib/dataApi";
import { fmtPctSigned, fmtPrice, fmtUSD, fmtUSDSignedText } from "@/lib/format";
import type { Outcome } from "@/lib/orderRules";
import { outcomeName, type TableRow } from "@/lib/types";
import { useBalanceAllowance } from "@/lib/useBalanceAllowance";
import { useClobSession } from "@/lib/useClobSession";
import { midFromBook, useLiveBook } from "@/lib/useLiveMarket";
import { useUserMarketPositions } from "@/lib/useUserPositions";
import { OrderTicket } from "./OrderTicket";

/** What the linked account holds in this market, with a button to sell it. */
export function PositionCard({ market }: { market: TableRow }) {
  const session = useClobSession();
  const { tokenYes, tokenNo } = market;
  const [selling, setSelling] = useState<Outcome | null>(null);

  // Entry price and P&L come from Polymarket's Data API, which follows trades
  // with a few seconds' delay.
  const positions = useUserMarketPositions(session.funderAddress, [
    tokenYes,
    tokenNo,
  ]);

  // Share counts come from the exchange itself once the user is signed in,
  // because it checks orders against those.
  const bookYes = useLiveBook(tokenYes);
  const bookNo = useLiveBook(tokenNo);
  const version =
    bookYes?.info?.version ??
    bookNo?.info?.version ??
    positions.yes?.version ??
    positions.no?.version;
  const [shareYes, shareNo] = useMemo(
    () =>
      [tokenYes, tokenNo].map((tokenId) =>
        tokenId && version ? { tokenId, version } : null,
      ),
    [tokenYes, tokenNo, version],
  );
  const balanceYes = useBalanceAllowance(session.client, shareYes).balance;
  const balanceNo = useBalanceAllowance(session.client, shareNo).balance;

  if (!session.funderAddress) return null;

  const midYes = midFromBook(bookYes) ?? market.impliedYes;
  const midNo = midFromBook(bookNo) ?? (midYes != null ? 1 - midYes : null);
  const sides = (
    [
      ["yes", positions.yes, balanceYes, midYes],
      ["no", positions.no, balanceNo, midNo],
    ] as const
  ).map(([outcome, position, balance, mid]) => {
    const shares =
      balance != null ? Number(balance) / 1e6 : (position?.size ?? 0);
    const settled = position?.redeemable ?? false;
    return {
      outcome,
      position,
      shares,
      settled,
      won: position != null && stageOf(position) === "won",
      worth: settled ? (position?.currentValue ?? 0) : shares * (mid ?? 0),
    };
  });
  const held = sides.filter((s) => s.shares > 0);

  if (held.length === 0) {
    const known =
      positions.loaded || (balanceYes != null && balanceNo != null);
    return (
      <Card>
        <p className="flex items-center gap-2 text-[12px] text-muted">
          {known ? (
            "You don't hold any shares in this market."
          ) : positions.error ? (
            "Couldn't load your position. The next try is in half a minute."
          ) : (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Loading your position…
            </>
          )}
        </p>
      </Card>
    );
  }

  const cost = held.reduce((sum, h) => sum + (h.position?.initialValue ?? 0), 0);
  const pnl = held.reduce((sum, h) => sum + (h.position?.cashPnl ?? 0), 0);

  return (
    <>
      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          {held.map((h) => (
            <Holding
              key={h.outcome}
              name={outcomeName(market, h.outcome)}
              {...h}
              onSell={
                h.settled || h.shares < 0.01
                  ? undefined
                  : () => setSelling(h.outcome)
              }
            />
          ))}
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-wider text-muted-2">
              Worth now
            </span>
            <span className="tabular text-lg font-semibold text-foreground">
              {fmtUSD(held.reduce((sum, h) => sum + h.worth, 0))}
            </span>
            <Pnl
              usd={pnl}
              pct={cost > 0 ? (pnl / cost) * 100 : 0}
              label="P&L "
            />
          </div>
        </div>
      </Card>
      <OrderTicket
        open={selling !== null}
        market={market}
        initialOutcome={selling ?? "yes"}
        side="sell"
        maxShares={sides.find((s) => s.outcome === selling)?.shares}
        onClose={() => setSelling(null)}
      />
    </>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-border bg-surface/40 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
        <Wallet className="h-3 w-3" aria-hidden="true" />
        Your position
      </h2>
      {children}
    </section>
  );
}

function Holding({
  name,
  outcome,
  shares,
  worth,
  settled,
  won,
  position,
  onSell,
}: {
  name: string;
  outcome: Outcome;
  shares: number;
  worth: number;
  settled: boolean;
  won: boolean;
  position: Position | null;
  onSell?: () => void;
}) {
  const yes = outcome === "yes";
  return (
    <div className="flex flex-col">
      <span className="text-[10px] uppercase tracking-wider text-muted-2">
        {name} shares
      </span>
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "tabular text-lg font-semibold",
            yes ? "text-emerald-300" : "text-rose-300",
          )}
        >
          {shares.toFixed(2)}
        </span>
        {won ? (
          <a
            href="/portfolio"
            className="rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
            title="This market has settled. Claim your winnings in your portfolio."
          >
            Redeem
          </a>
        ) : onSell ? (
          <button
            type="button"
            onClick={onSell}
            className={cn(
              "rounded-md border px-2 py-0.5 text-[11px] font-semibold",
              yes
                ? "border-emerald-400/30 bg-emerald-500/5 text-emerald-300 hover:bg-emerald-500/15"
                : "border-rose-400/30 bg-rose-500/5 text-rose-300 hover:bg-rose-500/15",
            )}
          >
            Sell
          </button>
        ) : null}
      </div>
      <div className="mt-0.5 flex flex-col text-[10px] text-muted">
        <span className="tabular">
          {settled
            ? `Settled: worth ${fmtUSD(worth)}`
            : position && position.avgPrice > 0
              ? `Bought at ${fmtPrice(position.avgPrice)}, now ${fmtPrice(worth / shares)}`
              : `Worth ${fmtUSD(worth)}`}
        </span>
        {position ? (
          <Pnl usd={position.cashPnl} pct={position.percentPnl} />
        ) : null}
      </div>
    </div>
  );
}

function Pnl({
  usd,
  pct,
  label,
}: {
  usd: number;
  pct: number;
  label?: string;
}) {
  if (Math.abs(usd) < 0.005) return null;
  return (
    <span
      className={cn(
        "tabular text-[11px] font-medium",
        usd > 0 ? "text-emerald-300" : "text-rose-300",
      )}
    >
      {label}
      {fmtUSDSignedText(usd)}
      {Math.abs(pct) >= 0.05 ? (
        <span className="ml-1 opacity-80">({fmtPctSigned(pct)})</span>
      ) : null}
    </span>
  );
}
