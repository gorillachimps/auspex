"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { stageOf } from "@/lib/dataApi";
import { useClobSession } from "@/lib/useClobSession";
import { useBalanceAllowance } from "@/lib/useBalanceAllowance";
import { sessionStep } from "@/lib/sessionStep";
import { useAutoSignIn } from "@/lib/useAutoSignIn";
import { useUserPositions } from "@/lib/useUserPositions";
import { cn } from "@/lib/cn";
import { fmtPctSigned, fmtUSD, fmtUSDSignedText } from "@/lib/format";
import { StepNotice } from "./StepNotice";

const fmtSignedUSD = fmtUSDSignedText;
const fmtSignedPct = fmtPctSigned;

/**
 * Headline total-balance widget for /portfolio:
 *
 *   total = pUSD in the account
 *         + what all shares it holds are worth, unclaimed winnings included
 *
 *   unrealized P&L = P&L of the positions that are still open
 *
 * Positions are public, but the cash needs a sign-in to Polymarket, and so does
 * selling. While that is missing, this shows the button for it.
 *
 * Renders nothing when the wallet isn't connected, so the portfolio page stays
 * clean for unauthenticated viewers.
 */
export function TotalBalance() {
  const session = useClobSession();
  useAutoSignIn();
  const allowance = useBalanceAllowance(session.client);
  const positions = useUserPositions(session.funderAddress);

  const stats = useMemo(() => {
    // Liquid pUSD: 6-decimal collateral units → divide by 1e6 for dollars.
    const liquid =
      allowance.balance != null ? Number(allowance.balance) / 1_000_000 : 0;
    const ps = positions.positions ?? [];
    const inPositions = ps.reduce((s, p) => s + p.currentValue, 0);
    const open = ps.filter((p) => stageOf(p) === "open");
    const cashPnl = open.reduce((s, p) => s + p.cashPnl, 0);
    const initialValue = open.reduce((s, p) => s + p.initialValue, 0);
    const total = liquid + inPositions;
    const pctPnl = initialValue > 0 ? (cashPnl / initialValue) * 100 : 0;
    const won = ps.filter((p) => stageOf(p) === "won").length;
    return {
      liquid,
      inPositions,
      cashPnl,
      total,
      pctPnl,
      count: open.length,
      won,
    };
  }, [allowance.balance, positions.positions]);

  // Someone who signed in before waits a moment at most, too short for a message.
  const waiting = session.status === "loading" || session.status === "deriving";
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    setLongWait(false);
    if (!waiting) return;
    const id = setTimeout(() => setLongWait(true), 400);
    return () => clearTimeout(id);
  }, [waiting]);

  if (!session.funderAddress) return null;
  const step = waiting && !longWait ? null : sessionStep(session);
  const signedOut = session.status === "linked" || session.status === "error";

  // The cash and the positions come from different places, so each tile shows on
  // its own whether it is still loading.
  const liquidLoading = allowance.balance == null;
  const positionsLoading = positions.positions == null;
  const allLoading = liquidLoading && positionsLoading;

  const pnlSign =
    stats.cashPnl > 0.005 ? 1 : stats.cashPnl < -0.005 ? -1 : 0;

  return (
    <section className="mt-4 rounded-md border border-border bg-surface/40 p-4">
      <h2 className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
        <Wallet className="h-3 w-3" aria-hidden="true" />
        Total balance
        {(allowance.loading || positions.loading) && !allLoading ? (
          <Loader2 className="h-3 w-3 animate-spin opacity-60" aria-hidden="true" />
        ) : null}
      </h2>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="tabular text-3xl font-semibold tracking-tight text-foreground">
          {signedOut ? (
            "—"
          ) : liquidLoading || positionsLoading ? (
            <span className="inline-block h-8 w-32 animate-pulse rounded bg-surface-2" />
          ) : (
            fmtUSD(stats.total)
          )}
        </span>
        {!positionsLoading && Math.abs(stats.cashPnl) >= 0.005 ? (
          <span
            className={cn(
              "tabular text-[13px] font-medium",
              pnlSign > 0
                ? "text-emerald-300"
                : pnlSign < 0
                  ? "text-rose-300"
                  : "text-muted",
            )}
          >
            {fmtSignedUSD(stats.cashPnl)}
            {Math.abs(stats.pctPnl) >= 0.05 ? (
              <span className="ml-1 opacity-80">
                ({fmtSignedPct(stats.pctPnl)})
              </span>
            ) : null}
            <span className="ml-1 text-[10px] uppercase tracking-wider text-muted-2">
              unrealized
            </span>
          </span>
        ) : null}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Tile
          label="Available to trade"
          value={
            signedOut ? "—" : liquidLoading ? null : fmtUSD(stats.liquid)
          }
          hint="pUSD you can spend on new orders"
        />
        <Tile
          label="In positions"
          value={positionsLoading ? null : fmtUSD(stats.inPositions)}
          hint={
            positionsLoading
              ? undefined
              : stats.count > 0
                ? `${stats.count} open position${stats.count === 1 ? "" : "s"}`
                : stats.won > 0
                  ? "Settled, ready to redeem"
                  : "No open positions"
          }
        />
        <Tile
          label="Unrealized P&L"
          value={positionsLoading ? null : fmtSignedUSD(stats.cashPnl)}
          tone={pnlSign > 0 ? "emerald" : pnlSign < 0 ? "rose" : "neutral"}
          hint={
            positionsLoading
              ? undefined
              : Math.abs(stats.pctPnl) >= 0.05
                ? `${fmtSignedPct(stats.pctPnl)} on entry cost`
                : "—"
          }
        />
      </div>
      {step ? <StepNotice step={step} className="mt-3" /> : null}
    </section>
  );
}

function Tile({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  /** `null` means "still loading" — renders a skeleton bar in place of the
   *  number. The component handles loading per-tile so independent data
   *  sources don't make the whole widget flash placeholder values. */
  value: string | null;
  hint?: string;
  tone?: "neutral" | "emerald" | "rose";
}) {
  const colour =
    tone === "emerald"
      ? "text-emerald-300"
      : tone === "rose"
        ? "text-rose-300"
        : "text-foreground";
  return (
    <div className="rounded-md border border-border/60 bg-background/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-2">
        {label}
      </div>
      {value == null ? (
        <div className="my-0.5 h-5 w-20 animate-pulse rounded bg-surface-2" />
      ) : (
        <div className={cn("tabular text-base font-semibold", colour)}>
          {value}
        </div>
      )}
      {hint ? (
        <div className="tabular text-[10px] text-muted-2">{hint}</div>
      ) : null}
    </div>
  );
}

