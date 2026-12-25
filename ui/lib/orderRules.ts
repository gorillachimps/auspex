// What an order has to meet before it is sent, and what to tell the user when
// Polymarket refuses one. Pure functions, so they can be tested without a page.

import { fmtUSD } from "./format";
import type { OrderReply } from "./polymarket";
import { decimalsForTick } from "./tick";

export type Outcome = "yes" | "no";
export type SideMode = "buy" | "sell";
export type OrderMode = "limit" | "market";

/** Smallest order Polymarket fills right away, in dollars (buys only). */
export const MIN_TAKER_USD = 1;
/** Smallest limit order on every market so far, in shares. The live value comes
 *  with the order book. */
export const DEFAULT_MIN_SHARES = 5;

/** A number as people type it: "12.5", ".43", or "12,5" with a decimal comma.
 *  NaN for anything else, "1,000" included, because it could mean either. */
export function parseAmount(text: string): number {
  const t = text.trim();
  if (/^\d*,\d{1,2}$/.test(t)) return Number(t.replace(",", "."));
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

/** The nearest price Polymarket accepts at this tick, never 0 or 1. */
export function snapToTick(price: number, tick: number): number {
  const snapped = Math.min(
    1 - tick,
    Math.max(tick, Math.round(price / tick) * tick),
  );
  // Drops the noise of the multiplication: 0.30000000000000004 → 0.3.
  return Number(snapped.toFixed(decimalsForTick(tick)));
}

/** A price as the limit field shows it. */
export function fmtTickPrice(price: number, tick: number): string {
  return snapToTick(price, tick).toFixed(decimalsForTick(tick));
}

/** Shares that a limit buy of this many dollars asks for. Polymarket takes two
 *  decimals. */
export function sharesForUsd(usd: number, price: number): number {
  if (!(usd > 0) || !(price > 0)) return 0;
  return Math.floor((usd / price) * 100 + 1e-6) / 100;
}

/** Largest amount with two decimals that is not above `n`. */
export function floorCents(n: number): number {
  return Math.floor(n * 100 + 1e-6) / 100;
}

export type OrderDraft = {
  side: SideMode;
  mode: OrderMode;
  /** What the outcome is called, e.g. "Yes" or "Up". */
  outcome: string;
  /** Dollars for a buy, shares for a sell. NaN when the field is empty. */
  amount: number;
  /** Limit price. */
  price: number;
  tick: number;
  /** Smallest limit order, in shares. */
  minShares: number;
  /** Shares of the outcome the account can sell. Null when not known. */
  held: number | null;
  /** How much the book can fill at once. Null until it loads. */
  fill: { shares: number } | null;
};

/** Reasons not to send an order yet, in plain words. Empty when it's fine. */
export function orderProblems(d: OrderDraft): string[] {
  const problems: string[] = [];
  const typed = Number.isFinite(d.amount) && d.amount > 0;

  if (d.mode === "limit") {
    const steps = d.price / d.tick;
    if (!(d.price >= d.tick - 1e-9 && d.price <= 1 - d.tick + 1e-9)) {
      problems.push(
        `Enter a price from ${fmtTickPrice(0, d.tick)} to ${fmtTickPrice(1, d.tick)}.`,
      );
    } else if (Math.abs(steps - Math.round(steps)) > 1e-6) {
      problems.push(`The price has to be a multiple of ${d.tick}.`);
    }
  }
  if (!typed) {
    problems.push(
      d.side === "buy"
        ? "Enter how much to spend."
        : "Enter how many shares to sell.",
    );
    return problems;
  }
  if (d.side === "sell" && d.held != null && d.amount > d.held + 1e-6) {
    problems.push(
      d.held > 0
        ? `You hold ${d.held.toFixed(2)} ${d.outcome} shares.`
        : `You hold no ${d.outcome} shares.`,
    );
  }

  if (d.mode === "limit") {
    if (problems.length > 0) return problems;
    const shares =
      d.side === "buy" ? sharesForUsd(d.amount, d.price) : floorCents(d.amount);
    if (shares < d.minShares) {
      problems.push(
        d.side === "buy"
          ? `The smallest limit order here is ${d.minShares} shares, ${fmtUSD(d.minShares * d.price)} at this price.`
          : `The smallest limit order here is ${d.minShares} shares.`,
      );
    } else if (
      d.side === "buy" &&
      d.fill != null &&
      d.fill.shares > 0 &&
      shares * d.price < MIN_TAKER_USD
    ) {
      problems.push(
        `An order that fills right away has to be at least ${fmtUSD(MIN_TAKER_USD)}.`,
      );
    }
    return problems;
  }

  if (d.side === "buy" && d.amount < MIN_TAKER_USD) {
    problems.push(`The smallest market order is ${fmtUSD(MIN_TAKER_USD)}.`);
  } else if (d.fill != null && d.fill.shares === 0) {
    problems.push(
      d.side === "buy"
        ? `Nobody is selling ${d.outcome} shares right now. You can place a limit order.`
        : `Nobody is buying ${d.outcome} shares right now. You can place a limit order.`,
    );
  }
  return problems;
}

const NOTHING_FILLED =
  "The price moved before the order arrived, so nothing was filled. Check the new price and try again.";

/** What to tell the user about an order that Polymarket has answered. */
export function describeReply(
  reply: OrderReply,
  order: {
    side: SideMode;
    mode: OrderMode;
    /** What the outcome is called, e.g. "Yes" or "Up". */
    outcome: string;
    /** Dollars of a buy at market. Shares of a sale or a limit order. */
    amount: number;
    /** Limit price as the user typed it. */
    price?: string;
  },
): { tone: "success" | "info" | "error"; text: string } {
  const { side, mode, outcome, amount, price } = order;
  const buying = side === "buy";
  if (reply.outcome === "nothing") {
    return { tone: "error", text: NOTHING_FILLED };
  }
  if (reply.outcome === "held") {
    return {
      tone: "info",
      text: "Polymarket accepted your order and holds it for a moment before it trades. Your portfolio then shows the result.",
    };
  }
  if (reply.outcome === "waiting") {
    return {
      tone: "success",
      text: `Order placed: ${side} ${amount.toFixed(2)} ${outcome} shares at $${price}. It waits until someone accepts your price.`,
    };
  }
  const { shares, usd } = reply;
  if (shares == null || usd == null) {
    return {
      tone: "success",
      text: "Polymarket accepted your order. Your portfolio shows in a moment how much was filled.",
    };
  }

  let text = `${buying ? "Bought" : "Sold"} ${shares.toFixed(2)} ${outcome} shares for ${fmtUSD(usd)} before any fee.`;
  if (mode === "limit") {
    // Below its limit price, a buy gets more shares for the same money or the
    // same shares for less. It is complete in both cases.
    const complete =
      shares >= amount - 0.01 ||
      (buying && usd >= amount * Number(price) - 0.01);
    if (!complete) text += ` The rest waits at $${price}.`;
  } else if (buying && usd < amount * 0.98) {
    text += ` The rest of your ${fmtUSD(amount)} wasn't spent.`;
  } else if (!buying && shares < amount - 0.01) {
    text += ` You keep the other ${(amount - shares).toFixed(2)}.`;
  }
  return { tone: "success", text };
}

/** Whether an error means that the user said no in the wallet. */
export function wasDeclined(message: string): boolean {
  return /user (rejected|denied)|rejected the request|declined/i.test(message);
}

/** Polymarket's reason for refusing an order, in plain words. Reasons this
 *  doesn't know are passed on as they are. */
export function explainOrderError(message: string): string {
  if (wasDeclined(message)) {
    return "You declined it in your wallet. Nothing was sent.";
  }
  if (/not enough balance|allowance/i.test(message)) {
    return "Polymarket says the account doesn't have enough available, or trading isn't approved yet. Open orders set money and shares aside too.";
  }
  if (/region|geo.?block|jurisdiction|country/i.test(message)) {
    return "Polymarket doesn't accept this order from your country.";
  }
  if (/no orderbook|orderbook .*does not exist|market.*(closed|resolved)/i.test(message)) {
    return "Polymarket has closed this market. It can't be traded any more.";
  }
  if (/no orders found to match|no match/i.test(message)) {
    return NOTHING_FILLED;
  }
  const smallest = /lower than the minimum: ([\d.]+)/i.exec(message);
  if (smallest) {
    return `The smallest order Polymarket takes here is ${Number(smallest[1])} shares.`;
  }
  if (/order timed out/i.test(message)) {
    return "Polymarket was too busy to take it. Nothing was placed, so you can try again.";
  }
  if (/too early|engine is restarting|status code 425/i.test(message)) {
    return "Polymarket's exchange is restarting. Nothing was placed. Try again in a minute.";
  }
  if (/trading is currently (disabled|cancel.only)|post.only mode/i.test(message)) {
    return "Polymarket has paused trading for the moment. Nothing was placed. Try again in a few minutes.";
  }
  if (/open order limit/i.test(message)) {
    return "This account has too many open orders. Cancel some of them first.";
  }
  if (/account is (frozen|paused)/i.test(message)) {
    return "Polymarket doesn't accept orders from this account at the moment.";
  }
  if (/^network error$/i.test(message.trim())) {
    return "Polymarket can't be reached. Check your internet connection and try again.";
  }
  if (/chain ?id/i.test(message)) {
    return "Your wallet is on another network. Switch it to Polygon and try again.";
  }
  // Wallet errors go on for many lines after the first one.
  return message.split("\n")[0].trim();
}
