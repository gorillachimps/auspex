"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { cn } from "@/lib/cn";
import { fmtImpliedPct } from "@/lib/format";
import { fetchSettledOutcome } from "@/lib/marketInfo";
import { midFromBook, useLiveBook } from "@/lib/useLiveMarket";
import { useClobSession } from "@/lib/useClobSession";
import { openDepositDialog } from "@/lib/depositDialog";
import { outcomeName, type TableRow } from "@/lib/types";
import { OrderTicket } from "./OrderTicket";

type Props = {
  market: TableRow;
};

type Outcome = "yes" | "no";

/**
 * Buy buttons of the market page, one per outcome, with the live price from the
 * order book. They open the order form. Selling belongs to PositionCard below.
 * Once the market is over, this shows how it settled.
 */
export function BuyPanel({ market }: Props) {
  const book = useLiveBook(market.tokenYes);
  const session = useClobSession();
  const [ticket, setTicket] = useState<Outcome | null>(null);
  // "Copy this fill" deep link (?copy=yes|no): read client-side so the market
  // page itself stays statically cacheable (ISR) — awaiting searchParams in the
  // page would force every crawler hit into a full dynamic render. Requires a
  // <Suspense> boundary around this component (see the market page).
  const copyParam = useSearchParams().get("copy");
  const autoOpenOutcome: Outcome | null =
    copyParam === "yes" || copyParam === "no" ? copyParam : null;

  const yesPrice = midFromBook(book) ?? market.impliedYes ?? null;
  const ended =
    !!market.endDate && Date.parse(market.endDate) <= Date.now();
  const over = ended || book?.closed === true;
  const disabled =
    !market.tokenYes || !market.tokenNo || session.status === "disabled";

  // "Copy this fill": open the ticket once on mount for the outcome named in
  // the URL. Guarded by a ref so closing the modal (or a re-render) doesn't
  // re-open it. Skipped if the market can't be traded.
  const autoOpenedRef = useRef(false);
  useEffect(() => {
    if (autoOpenedRef.current || !autoOpenOutcome || disabled || over) return;
    autoOpenedRef.current = true;
    setTicket(autoOpenOutcome);
  }, [autoOpenOutcome, disabled, over]);

  if (over) return <MarketOver slug={market.slug} closed={!!book?.closed} />;

  return (
    <>
      <section className="rounded-md border border-border bg-surface/40 p-3 sm:p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
            Place a trade
          </h2>
          <span className="text-[10px] text-muted-2">
            0% Auspex fee
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <BuyButton
            name={outcomeName(market, "yes")}
            price={yesPrice}
            tone="emerald"
            disabled={disabled}
            onClick={() => setTicket("yes")}
          />
          <BuyButton
            name={outcomeName(market, "no")}
            price={yesPrice != null ? 1 - yesPrice : null}
            tone="rose"
            disabled={disabled}
            onClick={() => setTicket("no")}
          />
        </div>
        {session.status === "unconnected" ? (
          <p className="mt-2 text-[11px] text-muted-2">
            <button
              type="button"
              onClick={openDepositDialog}
              className="text-accent hover:underline"
            >
              Connect a wallet
            </button>{" "}
            to trade.
          </p>
        ) : null}
      </section>

      <OrderTicket
        open={ticket !== null}
        market={market}
        initialOutcome={ticket ?? "yes"}
        onClose={() => setTicket(null)}
      />
    </>
  );
}

function BuyButton({
  name,
  price,
  tone,
  disabled,
  onClick,
}: {
  name: string;
  price: number | null;
  tone: "emerald" | "rose";
  disabled: boolean;
  onClick: () => void;
}) {
  const buy = tone === "emerald";
  const Icon = buy ? ArrowUpFromLine : ArrowDownToLine;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group relative flex flex-col items-start gap-1 rounded-md border px-3 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        buy
          ? "border-emerald-400/40 bg-emerald-500/10 hover:bg-emerald-500/20"
          : "border-rose-400/40 bg-rose-500/10 hover:bg-rose-500/20",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider",
          buy ? "text-emerald-200" : "text-rose-200",
        )}
      >
        <Icon className="h-3 w-3" aria-hidden="true" />
        Buy {name}
      </span>
      <span
        className={cn(
          "tabular text-[18px] font-bold",
          buy ? "text-emerald-100" : "text-rose-100",
        )}
      >
        {price != null ? fmtImpliedPct(price) : "—"}
      </span>
      <span
        className={cn(
          "text-[10px]",
          buy ? "text-emerald-200/60" : "text-rose-200/60",
        )}
      >
        {price != null
          ? `Pays $1 if market resolves ${name} · ${(price * 100).toFixed(1)}¢ a share`
          : "Pricing unavailable"}
      </span>
    </button>
  );
}

/** Replaces the Buy buttons once the market has closed or its end date has
 *  passed. The page can be older than that, so this asks Polymarket. */
function MarketOver({ slug, closed }: { slug: string; closed: boolean }) {
  const [outcome, setOutcome] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchSettledOutcome(slug)
      .then((o) => {
        if (!cancelled) setOutcome(o);
      })
      .catch(() => {
        // Without a result the notice below still says that trading is over.
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);
  return (
    <section
      role="status"
      className="rounded-md border border-amber-400/40 bg-amber-500/10 p-3 text-[13px] text-foreground sm:p-4"
    >
      {outcome ? (
        <>
          This market has settled: <strong>{outcome}</strong>.
        </>
      ) : closed ? (
        "Polymarket has closed this market. It can't be traded any more."
      ) : (
        "The end date has passed. The market is waiting for its result."
      )}
    </section>
  );
}
