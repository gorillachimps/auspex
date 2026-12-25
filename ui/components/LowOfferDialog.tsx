"use client";

import { fmtUSD } from "@/lib/format";
import type { Offer } from "@/lib/usePositionActions";
import { Dialog } from "./ui/Dialog";

/** Asks before a position is sold for much less than the portfolio shows. */
export function LowOfferDialog({
  offer: { position: p, shares, usd },
  onAnswer,
}: {
  offer: Offer;
  onAnswer: (sell: boolean) => void;
}) {
  const partly = shares < p.size - 0.01;
  return (
    <Dialog
      title="Sell for less than the value shown?"
      intro={<span className="line-clamp-2">{p.title}</span>}
      onClose={() => onAnswer(false)}
    >
      <p className="mt-3 text-[13px] leading-relaxed text-foreground/90">
        {partly
          ? `Buyers take only ${shares.toFixed(2)} of your ${p.size.toFixed(2)} ${p.outcome} shares right now, for about ${fmtUSD(usd)} before any fee.`
          : `Buyers pay about ${fmtUSD(usd)} for your ${p.size.toFixed(2)} ${p.outcome} shares right now, before any fee.`}{" "}
        The value shown is {fmtUSD(p.currentValue)}.
        {partly ? " You keep the shares that aren't sold." : ""}
      </p>
      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onAnswer(false)}
          className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-foreground"
        >
          Keep them
        </button>
        <button
          type="button"
          onClick={() => onAnswer(true)}
          className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-[13px] font-semibold text-rose-200 hover:bg-rose-500/25"
        >
          Sell for about {fmtUSD(usd)}
        </button>
      </div>
    </Dialog>
  );
}
