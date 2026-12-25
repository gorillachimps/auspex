"use client";

import { Wallet } from "lucide-react";
import { stageOf } from "@/lib/dataApi";
import { openFundsDialog } from "@/lib/depositDialog";
import { fmtCollateral, useBalanceAllowance } from "@/lib/useBalanceAllowance";
import { useClobSession } from "@/lib/useClobSession";
import { useUserPositions } from "@/lib/useUserPositions";

/** One dollar, the smallest order Polymarket fills. In millionths. */
const SMALLEST_ORDER = 1_000_000n;

/** Shown while the linked account has no money to trade with. */
export function FundingBanner() {
  const session = useClobSession();
  const { balance } = useBalanceAllowance(session.client);
  const empty = balance != null && balance < SMALLEST_ORDER;
  // Someone who holds shares has funded an account before.
  const { positions } = useUserPositions(empty ? session.funderAddress : null);
  if (!empty || !positions || positions.some((p) => stageOf(p) !== "done")) {
    return null;
  }
  return (
    <div className="border-b border-amber-400/30 bg-amber-500/10 text-amber-200">
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm">
        <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Your Polymarket account has {fmtCollateral(balance)}. Add money to
          start trading.
        </span>
        <button
          type="button"
          onClick={openFundsDialog}
          className="ml-auto rounded-md bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-100 ring-1 ring-amber-400/40 hover:bg-amber-400/30"
        >
          Add funds
        </button>
      </div>
    </div>
  );
}
