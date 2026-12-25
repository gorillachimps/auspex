"use client";

import { ExternalLink, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { stageOf, type Position } from "@/lib/dataApi";
import { fmtUSD } from "@/lib/format";
import { canClaim } from "@/lib/redeem";
import type { PositionActions } from "@/lib/usePositionActions";

/** What the user can do with a position: sell it, claim what it pays (here or
 *  on Polymarket), or nothing when it is worth nothing. */
export function PositionButton({
  position: p,
  actions,
  wide = false,
}: {
  position: Position;
  actions: PositionActions;
  /** Full width and larger, for the phone layout. */
  wide?: boolean;
}) {
  const stage = stageOf(p);
  if (stage === "done") {
    return (
      <span
        className={cn(
          "text-muted-2",
          wide ? "mt-2 block text-[12px]" : "text-[11px]",
        )}
      >
        {p.redeemable ? "Settled at $0" : "Too small to sell"}
      </span>
    );
  }

  const worth = fmtUSD(p.currentValue);
  const amount = wide ? ` · ${worth}` : null;
  const icon = wide ? "h-3 w-3" : "h-2.5 w-2.5";
  const style = cn(
    "items-center gap-1 rounded-md border font-semibold disabled:cursor-not-allowed disabled:opacity-40",
    wide
      ? "mt-2 flex w-full justify-center px-2 py-1.5 text-[12px]"
      : "inline-flex px-1.5 py-0.5 text-[10px]",
    stage === "won"
      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
      : "border-rose-400/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20",
  );
  const busy = actions.busy.has(p.asset);
  const spinner = (
    <Loader2 className={cn(icon, "animate-spin")} aria-hidden="true" />
  );

  if (stage === "won") {
    const { claim } = actions;
    if (claim && canClaim(p)) {
      return (
        <button
          type="button"
          onClick={() => claim([p])}
          disabled={actions.claiming}
          title={`This market has settled. Claim ${worth}, without gas.`}
          className={style}
        >
          {busy ? spinner : null}
          Redeem{amount}
        </button>
      );
    }
    return (
      <a
        href="https://polymarket.com/portfolio"
        target="_blank"
        rel="noopener noreferrer"
        title={`This market has settled. Claim ${worth} on Polymarket.`}
        className={style}
      >
        Redeem{amount}
        <ExternalLink className={icon} aria-hidden="true" />
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={() => actions.sell(p)}
      disabled={busy || !actions.canSell}
      title={`Sell all ${p.size.toFixed(2)} ${p.outcome} shares at the market price, about ${worth}`}
      className={style}
    >
      {busy ? spinner : <XCircle className={icon} aria-hidden="true" />}
      Close{amount}
    </button>
  );
}
