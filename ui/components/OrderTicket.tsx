"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { approvalsNeeded } from "@/lib/approvals";
import { cn } from "@/lib/cn";
import { openFundsDialog } from "@/lib/depositDialog";
import { DEFAULT_TAKER_FEE_RATE, maxBuyUsd } from "@/lib/fees";
import { fmtCents, fmtUSD } from "@/lib/format";
import {
  estimateMarketFill,
  limitFillNow,
  marketPriceLimit,
  type FillEstimate,
} from "@/lib/orderBook";
import {
  DEFAULT_MIN_SHARES,
  describeReply,
  explainOrderError,
  floorCents,
  fmtTickPrice,
  orderProblems,
  parseAmount,
  sharesForUsd,
  snapToTick,
  type OrderMode,
  type Outcome,
  type SideMode,
} from "@/lib/orderRules";
import {
  OrderUnconfirmed,
  placeLimitOrder,
  placeMarketOrder,
  refreshBalanceAllowance,
  Side,
} from "@/lib/polymarket";
import { sessionStep, type Step } from "@/lib/sessionStep";
import { track } from "@/lib/track";
import { outcomeName, type TableRow } from "@/lib/types";
import { useApprovals } from "@/lib/useApprovals";
import { useAutoSignIn } from "@/lib/useAutoSignIn";
import {
  fmtCollateral,
  notifyOrderSent,
  useBalanceAllowance,
} from "@/lib/useBalanceAllowance";
import { useClobSession } from "@/lib/useClobSession";
import {
  midFromBook,
  topAsk,
  topBid,
  useLiveBook,
  type Level,
  type LiveBook,
} from "@/lib/useLiveMarket";
import { ApprovalNotice } from "./ApprovalNotice";
import { StepNotice } from "./StepNotice";
import { Dialog } from "./ui/Dialog";

type Props = {
  open: boolean;
  market: TableRow | null;
  initialOutcome: Outcome;
  /** "sell" takes the amount in shares and offers what the account holds. */
  side?: SideMode;
  /** Shares held of `initialOutcome`. A sell starts with all of them. */
  maxShares?: number;
  onClose: () => void;
};

/** Market orders from this size on ask for a second click. */
const REVIEW_FROM_USD = 100;
/** How long to wait for the order book before saying that it didn't load. */
const BOOK_WAIT_MS = 6_000;
const QUICK_SIZES = [10, 50, 100, 500];

/** The order form. A fresh one is made every time it opens. */
export function OrderTicket({ open, market, ...rest }: Props) {
  if (!open || !market) return null;
  return (
    <Ticket
      key={`${market.id}-${rest.initialOutcome}`}
      market={market}
      {...rest}
    />
  );
}

function Ticket({
  market,
  initialOutcome,
  side = "buy",
  maxShares,
  onClose,
}: Omit<Props, "open" | "market"> & { market: TableRow }) {
  const session = useClobSession();
  const router = useRouter();
  const buying = side === "buy";
  const [outcome, setOutcome] = useState<Outcome>(initialOutcome);
  // Market first: whoever presses a Yes or No button expects to trade at once,
  // and a limit order is one click away.
  const [mode, setMode] = useState<OrderMode>("market");
  /** The limit price that the user typed or picked. */
  const [ownPrice, setOwnPrice] = useState<string | null>(null);
  /** The market's price at the moment the Limit tab opened. It stays, so that no
   *  order goes out at a price the user hasn't read. */
  const [startPrice, setStartPrice] = useState<string | null>(null);
  const [sizeStr, setSizeStr] = useState(() => {
    if (buying) return "5";
    // Rounded down: asking for more than the account holds is refused.
    return maxShares ? floorCents(maxShares).toFixed(2) : "";
  });
  const [submitting, setSubmitting] = useState(false);
  /** Set by "Review": which order the user checked, and the last price of its
   *  estimate. The price limit that follows from it stays when the order book
   *  moves. Once the book is `past` that limit, the order needs a new review,
   *  even if the price comes back. */
  const [check, setCheck] = useState<{
    order: string;
    price: number;
    past: boolean;
  } | null>(null);
  // Open for limit orders, where the price is picked against the book, and
  // closed for market orders, until the user opens or closes it.
  const [bookPref, setBookPref] = useState<boolean | null>(null);
  const bookOpen = bookPref ?? mode === "limit";

  useAutoSignIn();

  // The user can close this form while an order is on its way, and open another.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // --- The market right now -------------------------------------------------

  const name = outcomeName(market, outcome);
  const tokenId = outcome === "yes" ? market.tokenYes : market.tokenNo;
  // Both, so that switching between the outcomes doesn't wait for a reply.
  const bookYes = useLiveBook(market.tokenYes);
  const bookNo = useLiveBook(market.tokenNo);
  const book = outcome === "yes" ? bookYes : bookNo;
  const bid = topBid(book);
  const ask = topAsk(book);
  const mid = bid != null && ask != null ? (bid + ask) / 2 : null;
  const version = book?.info?.version ?? null;
  const negRisk = book?.info?.negRisk ?? market.negRisk;
  const tick = book?.info?.tickSize ?? market.tickSize ?? 0.01;
  const feeRate = market.feeRate ?? DEFAULT_TAKER_FEE_RATE;
  const midNo = midFromBook(bookNo);
  const yesPrice =
    midFromBook(bookYes) ??
    (midNo != null ? 1 - midNo : null) ??
    market.impliedYes ??
    null;

  const [waitedForBook, setWaitedForBook] = useState(false);
  useEffect(() => {
    if (book) return;
    const timer = setTimeout(() => setWaitedForBook(true), BOOK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [book]);

  // --- What the account can trade with --------------------------------------

  const share = useMemo(
    () => (tokenId && version ? { tokenId, version } : null),
    [tokenId, version],
  );
  const balance = useBalanceAllowance(session.client, buying ? undefined : share);
  const available =
    balance.balance != null ? floorCents(Number(balance.balance) / 1e6) : null;
  const cash = buying ? available : null;
  const held = buying
    ? null
    : (available ??
      (outcome === initialOutcome && maxShares != null
        ? floorCents(maxShares)
        : null));

  const needs = useMemo(
    () =>
      session.status === "ready" && version
        ? approvalsNeeded(side, version, negRisk)
        : [],
    [session.status, side, version, negRisk],
  );
  const approvals = useApprovals(session.funderAddress, needs);
  // Polymarket keeps its own copy of approvals. Once a missing one is given,
  // have it look again, or it would still refuse the order.
  const wasMissing = useRef(false);
  const missing = approvals.missing.length > 0;
  useEffect(() => {
    if (missing) wasMissing.current = true;
    if (missing || !wasMissing.current || !session.client) return;
    wasMissing.current = false;
    refreshBalanceAllowance(
      session.client,
      buying ? undefined : (share ?? undefined),
    ).catch(() => {});
  }, [missing, session.client, buying, share]);

  // --- The order ------------------------------------------------------------

  const currentPrice = fmtTickPrice(priceOf(yesPrice ?? 0.5, outcome), tick);
  const priceStr = ownPrice ?? startPrice ?? currentPrice;
  const loaded = book != null;
  useEffect(() => {
    setStartPrice(mode === "limit" && loaded ? currentPrice : null);
    // Not with every move of the price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, outcome, loaded]);
  const price = parseAmount(priceStr);
  const typed = parseAmount(sizeStr);
  // Polymarket adds its fee to a buy that fills at once, so spending the whole
  // balance leaves nothing to pay it with. A market order is lowered to what
  // fits.
  const mostToSpend = cash != null ? maxBuyUsd(cash, ask, feeRate) : null;
  const fillsAtOnce = mode === "market" || (ask != null && price >= ask - 1e-9);
  const lowered =
    buying &&
    mode === "market" &&
    cash != null &&
    mostToSpend != null &&
    typed > mostToSpend &&
    typed <= cash;
  const amount = lowered ? mostToSpend : typed;

  const limitShares = buying
    ? sharesForUsd(typed, price)
    : typed > 0
      ? floorCents(typed)
      : 0;
  const limitUsd = limitShares * (price > 0 ? price : 0);

  const marketFill = useMemo(
    () =>
      mode === "market" && book && amount > 0
        ? estimateMarketFill({
            side,
            amount,
            asks: book.asks,
            bids: book.bids,
            mid,
            feeRate,
          })
        : null,
    [mode, book, amount, side, mid, feeRate],
  );
  const fillsNow = useMemo(
    () =>
      mode === "limit" && book && limitShares > 0 && price > 0
        ? limitFillNow({
            side,
            shares: limitShares,
            price,
            asks: book.asks,
            bids: book.bids,
            feeRate,
          })
        : null,
    [mode, book, limitShares, price, side, feeRate],
  );
  const livePrice = marketFill?.worstPrice ?? null;
  // A change to the order or the account makes the check void.
  const order = [session.funderAddress, outcome, mode, sizeStr, tick].join(" ");
  const checked = check?.order === order ? check : null;
  const checkedLimit = checked
    ? marketPriceLimit(side, checked.price, tick)
    : null;
  if (
    checked &&
    !checked.past &&
    checkedLimit != null &&
    livePrice != null &&
    (buying ? livePrice > checkedLimit : livePrice < checkedLimit)
  ) {
    setCheck({ ...checked, past: true });
  }
  const reviewing = checked != null && !checked.past;
  const worstPrice = reviewing ? checked.price : livePrice;
  /** The worst price a market order may trade at. */
  const priceLimit =
    worstPrice != null
      ? fmtTickPrice(marketPriceLimit(side, worstPrice, tick), tick)
      : null;

  const problems = orderProblems({
    side,
    mode,
    outcome: name,
    amount,
    price,
    tick,
    minShares: book?.info?.minOrderSize ?? DEFAULT_MIN_SHARES,
    held,
    fill: mode === "market" ? marketFill : fillsNow,
  });
  const orderUsd = mode === "limit" ? limitUsd : (marketFill?.usdc ?? 0);

  const needsReview =
    mode === "market" &&
    (checked != null ||
      (buying ? amount : (marketFill?.usdc ?? 0)) >= REVIEW_FROM_USD);

  const blocker = ((): Step | null => {
    if (book?.closed) {
      return {
        text: "Polymarket has closed this market. It can't be traded any more.",
      };
    }
    const signIn = sessionStep(session);
    if (signIn) return signIn;
    if (!book) {
      return {
        text: waitedForBook
          ? "The order book didn't load. Check your connection, then open this form again."
          : "Loading the order book…",
      };
    }
    if (buying && cash != null) {
      const spends = mode === "market" ? amount : limitUsd;
      const costs = mode === "market" ? amount : limitUsd + (fillsNow?.feeUsd ?? 0);
      if (costs > cash + 0.001) {
        const have = `You have ${fmtCollateral(balance.balance)} to trade with.`;
        return {
          text:
            spends > cash + 0.001
              ? have
              : `${have} With Polymarket's fee this order costs ${fmtUSD(costs)}.`,
          action: { label: "Add funds", run: openFundsDialog },
        };
      }
    }
    return null;
  })();

  const canSubmit =
    session.status === "ready" &&
    session.client != null &&
    !!tokenId &&
    problems.length === 0 &&
    !blocker &&
    !missing &&
    !submitting;

  function pickOutcome(next: Outcome) {
    if (next === outcome) return;
    setOutcome(next);
    setOwnPrice(null);
    setStartPrice(null);
  }

  async function submit() {
    if (!session.client || !tokenId) return;
    if (mode === "market" && worstPrice == null) return;
    if (needsReview && !reviewing) {
      setCheck({ order, price: worstPrice!, past: false });
      return;
    }
    setSubmitting(true);
    const id = toast.loading(
      `Placing your order: ${buying ? "buy" : "sell"} ${name}. Confirm it in your wallet.`,
    );
    const common = {
      client: session.client,
      tokenID: tokenId,
      version,
      tick: book?.info?.tickSize,
      side: buying ? Side.BUY : Side.SELL,
      negRisk,
    };
    const tracked = {
      outcome,
      side,
      orderMode: mode,
      slug: market.slug,
      family: market.family,
    };
    const close = () => {
      if (mounted.current) onClose();
    };
    try {
      const reply = await (mode === "limit"
        ? placeLimitOrder({ ...common, price, size: limitShares })
        : placeMarketOrder({
            ...common,
            amount,
            worstPrice: worstPrice!,
            balanceUsd: cash ?? undefined,
          }));
      notifyOrderSent();
      const { tone, text } = describeReply(reply, {
        side,
        mode,
        outcome: name,
        amount: mode === "limit" ? limitShares : amount,
        price: priceStr,
      });
      toast[tone](text, { id, duration: 8000 });
      if (reply.outcome === "nothing") return;
      track("order_placed", {
        ...tracked,
        size_usd: orderUsd,
        price: mode === "limit" ? price : marketFill?.avgPrice,
      });
      close();
    } catch (e) {
      const message = (e as Error).message ?? "unknown error";
      track("order_failed", { ...tracked, reason: message.slice(0, 80) });
      if (e instanceof OrderUnconfirmed) {
        notifyOrderSent();
        toast.warning(message, {
          id,
          duration: 30_000,
          action: {
            label: "Portfolio",
            onClick: () => router.push("/portfolio"),
          },
        });
        close();
        return;
      }
      toast.error(`Order not placed. ${explainOrderError(message)}`, {
        id,
        duration: 9000,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const verb = buying ? "Buy" : "Sell";
  return (
    <Dialog
      title={buying ? "Buy shares" : "Sell shares"}
      intro={<span className="line-clamp-2">{market.question}</span>}
      initialFocus='input[inputmode="decimal"]'
      onClose={onClose}
    >
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(["yes", "no"] as const).map((o) => (
          <SideButton
            key={o}
            active={outcome === o}
            tone={o === "yes" ? "emerald" : "rose"}
            onClick={() => pickOutcome(o)}
            label={outcomeName(market, o)}
            sub={
              yesPrice != null
                ? fmtCents(priceOf(yesPrice, o)).replace(".0", "")
                : "—"
            }
          />
        ))}
      </div>

      <div className="mt-3 inline-flex w-full rounded-md border border-border-strong bg-background p-0.5">
        <ModeButton
          active={mode === "market"}
          label="Market"
          onClick={() => setMode("market")}
        />
        <ModeButton
          active={mode === "limit"}
          label="Limit"
          onClick={() => setMode("limit")}
        />
      </div>

      <TicketBook
        book={book}
        outcome={name}
        open={bookOpen}
        onToggle={() => setBookPref(!bookOpen)}
        onPickPrice={(p) => {
          setOwnPrice(fmtTickPrice(p, tick));
          setMode("limit");
        }}
      />

      <div
        className={cn("mt-3", mode === "limit" && "grid grid-cols-2 gap-3")}
      >
        {mode === "limit" ? (
          <Input
            label="Limit price"
            value={priceStr}
            onChange={setOwnPrice}
            prefix="$"
            suffix={`step ${tick}`}
            placeholder="0.50"
          />
        ) : null}
        {buying ? (
          <Input
            label={mode === "limit" ? "Size (USD)" : "Spend (USD)"}
            value={sizeStr}
            onChange={setSizeStr}
            prefix="$"
            placeholder="5.00"
          />
        ) : (
          <Input
            label="Shares to sell"
            value={sizeStr}
            onChange={setSizeStr}
            placeholder="0.00"
            max={
              held
                ? {
                    label: `Max ${held.toFixed(2)}`,
                    run: () => setSizeStr(held.toFixed(2)),
                  }
                : undefined
            }
          />
        )}
      </div>

      {buying ? (
        <QuickSizeRow
          onPick={(usd) => setSizeStr(String(usd))}
          maxUsd={fillsAtOnce ? mostToSpend : cash}
        />
      ) : null}

      {mode === "limit" ? (
        <>
          <PriceQuickRow
            tick={tick}
            bid={bid}
            ask={ask}
            onPick={(p) => setOwnPrice(fmtTickPrice(p, tick))}
          />
          <div className="mt-3 grid grid-cols-2 gap-3 text-[12px] text-muted">
            <Field
              label={buying ? "Shares" : "You receive"}
              value={
                limitShares > 0 && price > 0
                  ? buying
                    ? limitShares.toFixed(2)
                    : fmtUSD(limitUsd)
                  : "—"
              }
            />
            <Field
              label={buying ? "pUSD balance" : `${name} shares held`}
              value={
                buying
                  ? fmtCollateral(balance.balance)
                  : held != null
                    ? held.toFixed(2)
                    : "—"
              }
            />
          </div>
          <p className="mt-2 text-[11px] text-muted-2">
            {fillsNow && fillsNow.shares > 0
              ? `${fillsNow.shares >= limitShares - 0.005 ? "This fills right away" : "Part of this fills right away"}. Polymarket's fee for it is ${fmtFee(fillsNow.feeUsd)}.`
              : "This waits in the order book until someone accepts your price. Polymarket charges no fee for that."}
          </p>
        </>
      ) : (
        <FillEstimateCard
          side={side}
          estimate={marketFill}
          priceLimit={priceLimit}
          mid={mid}
          outcome={name}
          lowered={lowered}
        />
      )}

      {problems.length > 0 ? (
        <ul className="mt-3 space-y-1 text-[12px] text-rose-300">
          {problems.map((text) => (
            <li key={text} className="flex items-start gap-1.5">
              <AlertTriangle
                className="mt-0.5 h-3 w-3 shrink-0"
                aria-hidden="true"
              />
              {text}
            </li>
          ))}
        </ul>
      ) : null}

      {blocker ? (
        <StepNotice step={blocker} className="mt-3" />
      ) : missing ? (
        <ApprovalNotice
          session={session}
          slug={market.slug}
          side={side}
          approvals={approvals}
        />
      ) : null}

      {reviewing && marketFill ? (
        <ReviewNote
          side={side}
          fill={marketFill}
          priceLimit={priceLimit}
          outcome={name}
        />
      ) : checkedLimit != null ? (
        <p role="status" className="mt-3 text-[12px] text-amber-300">
          The price has moved past ${fmtTickPrice(checkedLimit, tick)}. Press
          Review to check your order at the new price.
        </p>
      ) : null}

      <p className="mt-4 text-[11px] text-muted-2">
        {submitting
          ? "The order goes ahead if you close this window. To cancel it, decline it in your wallet."
          : "Auspex adds no fee of its own. The order goes to Polymarket and carries Auspex's builder code."}
      </p>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() =>
            reviewing && !submitting ? setCheck(null) : onClose()
          }
          className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-foreground"
        >
          {submitting ? "Close" : reviewing ? "Back" : "Cancel"}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50",
            outcome === "yes"
              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
              : "border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25",
          )}
        >
          {submitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : null}
          {submitting
            ? "Placing…"
            : reviewing
              ? `Confirm: ${verb.toLowerCase()} ${name}`
              : needsReview
                ? `Review: ${verb.toLowerCase()} ${name}`
                : `${verb} ${name}`}
        </button>
      </div>
    </Dialog>
  );
}

/** Price of an outcome, from the price of Yes, and the other way round. */
function priceOf(yes: number, outcome: Outcome): number {
  return outcome === "yes" ? yes : 1 - yes;
}

function fmtFee(usd: number): string {
  return usd > 0 && usd < 0.005 ? "under $0.01" : fmtUSD(usd);
}

function ModeButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex-1 rounded px-2 py-1 text-[12px] font-semibold",
        active
          ? "bg-accent/15 text-accent ring-1 ring-accent/40"
          : "text-muted hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

function FillEstimateCard({
  side,
  estimate,
  priceLimit,
  mid,
  outcome,
  lowered,
}: {
  side: SideMode;
  estimate: FillEstimate | null;
  priceLimit: string | null;
  mid: number | null;
  outcome: string;
  /** The amount was lowered so that the balance also pays the fee. */
  lowered: boolean;
}) {
  if (!estimate || estimate.avgPrice == null) return null;
  const buying = side === "buy";
  const off = estimate.slippagePct;
  const total = buying
    ? estimate.usdc + estimate.feeUsd
    : estimate.usdc - estimate.feeUsd;
  return (
    <dl className="mt-3 rounded-md border border-border bg-surface/40 px-3 py-2 text-[12px]">
      <EstimateRow label="Estimated price">
        ${estimate.avgPrice.toFixed(4)}
        {off != null && mid != null ? (
          <span
            className={cn(
              "ml-2 text-[10px]",
              Math.abs(off) > 5
                ? "text-rose-300"
                : Math.abs(off) > 1
                  ? "text-amber-300"
                  : "text-muted-2",
            )}
            title={`Middle of the order book: $${mid.toFixed(4)}`}
          >
            {off < 0 ? "better" : "worse"} than mid by {Math.abs(off).toFixed(1)}%
          </span>
        ) : null}
      </EstimateRow>
      <EstimateRow label={buying ? "Highest price" : "Lowest price"}>
        ${priceLimit}
      </EstimateRow>
      <EstimateRow label={buying ? `${outcome} shares` : "Shares sold"}>
        {estimate.shares.toFixed(2)}
      </EstimateRow>
      <EstimateRow label="Polymarket fee">
        {fmtFee(estimate.feeUsd)}
      </EstimateRow>
      <EstimateRow label={buying ? "Total cost" : "You receive"} strong>
        {fmtUSD(total)}
      </EstimateRow>
      {lowered ? (
        <p className="mt-1.5 text-[11px] text-muted-2">
          Lowered a little so that your balance also covers the fee.
        </p>
      ) : null}
      {!estimate.fullyFillable ? (
        <p className="mt-1.5 text-[11px] text-amber-300">
          {buying
            ? `There are only ${fmtUSD(estimate.usdc)} worth of shares on offer. The rest of your order is dropped.`
            : `There are only buyers for ${estimate.shares.toFixed(2)} shares. You keep the rest.`}
        </p>
      ) : null}
    </dl>
  );
}

function EstimateRow({
  label,
  strong,
  children,
}: {
  label: string;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <dt className="text-muted">{label}</dt>
      <dd
        className={cn(
          "tabular",
          strong ? "font-semibold text-foreground" : "text-foreground/85",
        )}
      >
        {children}
      </dd>
    </div>
  );
}

function ReviewNote({
  side,
  fill,
  priceLimit,
  outcome,
}: {
  side: SideMode;
  fill: FillEstimate;
  priceLimit: string | null;
  outcome: string;
}) {
  return (
    <div
      role="status"
      className="mt-3 flex items-start gap-2 rounded-md border border-amber-400/40 bg-amber-500/10 p-3 text-[12px] text-amber-100/90"
    >
      <AlertTriangle
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
        aria-hidden="true"
      />
      <p>
        <span className="font-semibold text-amber-200">Check your order. </span>
        You {side === "buy" ? "buy" : "sell"} about {fill.shares.toFixed(2)}{" "}
        {outcome} shares at an average of ${(fill.avgPrice ?? 0).toFixed(3)}
        {fill.slippagePct != null && fill.slippagePct >= 0.05
          ? `, ${fill.slippagePct.toFixed(1)}% worse than the middle of the book`
          : ""}
        . If the price moves first, you {side === "buy" ? "pay at most" : "get at least"}{" "}
        ${priceLimit} a share.
      </p>
    </div>
  );
}

function SideButton({
  active,
  tone,
  onClick,
  label,
  sub,
}: {
  active: boolean;
  tone: "emerald" | "rose";
  onClick: () => void;
  label: string;
  sub: string;
}) {
  const colours = active
    ? tone === "emerald"
      ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
      : "border-rose-400/60 bg-rose-500/15 text-rose-200"
    : "border-border-strong bg-surface text-muted hover:bg-surface-2";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex flex-col items-center gap-0.5 rounded-md border py-2 text-[13px] font-semibold",
        colours,
      )}
    >
      {label}
      <span className="tabular text-[11px] opacity-70">{sub}</span>
    </button>
  );
}

function Input({
  label,
  value,
  onChange,
  prefix,
  suffix,
  placeholder,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  max?: { label: string; run: () => void };
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-2">
        <span>{label}</span>
        {max ? (
          <button
            type="button"
            onClick={max.run}
            className="rounded bg-surface-2 px-1.5 text-[10px] font-semibold text-accent hover:bg-accent/15"
          >
            {max.label}
          </button>
        ) : null}
      </span>
      <span className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[12px] text-muted-2">
            {prefix}
          </span>
        ) : null}
        <input
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          inputMode="decimal"
          spellCheck={false}
          autoComplete="off"
          className={cn(
            "w-full rounded-md border border-border-strong bg-background py-1.5 font-mono text-[13px] text-foreground placeholder:text-muted-2 focus:outline-none focus:ring-2 focus:ring-accent/40",
            prefix ? "pl-6" : "pl-3",
            suffix ? "pr-20" : "pr-3",
          )}
        />
        {suffix ? (
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
            {suffix}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** Compact shares formatter for book levels — "9.1k" / "924" / "5.68". */
function fmtBookSize(n: number): string {
  if (!isFinite(n)) return "—";
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 100) return n.toFixed(0);
  return n.toFixed(2);
}

const BOOK_LEVELS = 6;

/** The live order book of the chosen outcome. Pressing a level sets its price
 *  as the limit price. */
function TicketBook({
  book,
  outcome,
  open,
  onToggle,
  onPickPrice,
}: {
  book: LiveBook | null;
  outcome: string;
  open: boolean;
  onToggle: () => void;
  onPickPrice: (p: number) => void;
}) {
  return (
    <div className="mt-3 rounded-md border border-border bg-surface/40">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-muted hover:text-foreground"
      >
        <span>Order book · {outcome}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div className="border-t border-border/70 px-3 py-2">
          {book == null ? (
            <div className="py-1 text-[11px] text-muted-2">
              Loading the live book…
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <BookColumn
                  levels={book.bids}
                  tone="emerald"
                  label="Bids"
                  onPick={onPickPrice}
                />
                <BookColumn
                  levels={book.asks}
                  tone="rose"
                  label="Asks"
                  onPick={onPickPrice}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-muted-2">
                Press a price to use it for a limit order.
              </p>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function BookColumn({
  levels,
  tone,
  label,
  onPick,
}: {
  /** Best level last. */
  levels: Level[];
  tone: "emerald" | "rose";
  label: string;
  onPick: (p: number) => void;
}) {
  const best = levels
    .slice(-BOOK_LEVELS)
    .reverse()
    .map((l) => ({ price: Number(l.price), size: Number(l.size) }));
  const max = Math.max(...best.map((l) => l.size), 1);
  return (
    <div>
      <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-muted-2">
        <span>{label}</span>
        <span>Size</span>
      </div>
      <div className="space-y-px">
        {best.length === 0 ? (
          <div className="py-1 text-[11px] text-muted-2">Empty</div>
        ) : (
          best.map((l) => (
            <button
              key={l.price}
              type="button"
              onClick={() => onPick(l.price)}
              title={`Use $${l.price} as the limit price`}
              className="relative flex w-full items-center justify-between rounded-sm px-1.5 py-0.5 text-[11px] hover:bg-surface-2"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-y-0 left-0 rounded-sm",
                  tone === "emerald" ? "bg-emerald-500/15" : "bg-rose-500/15",
                )}
                style={{ width: `${Math.min(100, (l.size / max) * 100)}%` }}
              />
              <span
                className={cn(
                  "relative tabular font-medium",
                  tone === "emerald" ? "text-emerald-300" : "text-rose-300",
                )}
              >
                {l.price}
              </span>
              <span className="relative tabular text-muted">
                {fmtBookSize(l.size)}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

function PriceQuickRow({
  tick,
  bid,
  ask,
  onPick,
}: {
  tick: number;
  bid: number | null;
  ask: number | null;
  onPick: (p: number) => void;
}) {
  const mid = bid != null && ask != null ? (bid + ask) / 2 : null;
  return (
    <div className="mt-2 flex items-center gap-2">
      {[
        { label: "Bid", value: bid },
        { label: "Mid", value: mid },
        { label: "Ask", value: ask },
      ].map(({ label, value }) => (
        <button
          key={label}
          type="button"
          disabled={value == null}
          onClick={() => value != null && onPick(snapToTick(value, tick))}
          className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-0.5 text-[11px] font-medium text-muted hover:bg-surface-2 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="text-[10px] uppercase tracking-wider text-muted-2">
            {label}
          </span>
          <span className="tabular text-foreground/90">
            {value != null ? fmtTickPrice(value, tick) : "—"}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Amounts to click instead of typing. */
function QuickSizeRow({
  onPick,
  maxUsd,
}: {
  onPick: (usd: number) => void;
  /** The most the account can spend, in whole cents. Null when not known. */
  maxUsd: number | null;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {QUICK_SIZES.map((usd) => (
        <button
          key={usd}
          type="button"
          disabled={maxUsd != null && usd > maxUsd}
          onClick={() => onPick(usd)}
          className="inline-flex items-center rounded-md border border-border-strong bg-surface px-2 py-0.5 text-[11px] font-medium text-muted hover:bg-surface-2 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          ${usd}
        </button>
      ))}
      {maxUsd ? (
        <button
          type="button"
          onClick={() => onPick(maxUsd)}
          className="inline-flex items-center rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-accent hover:bg-accent/15"
          title="Everything the account can spend"
        >
          Max ${maxUsd.toFixed(2)}
        </button>
      ) : null}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[10px] uppercase tracking-wider text-muted-2">
        {label}
      </span>
      <span className="tabular text-foreground/90">{value}</span>
    </div>
  );
}
