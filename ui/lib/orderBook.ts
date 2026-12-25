// Pure order-book math, extracted from OrderTicket so it can be unit-tested
// without rendering React. No imports from component code — takes plain
// price/size level arrays.

import { takerFeeUsd } from "./fees";
import { decimalsForTick } from "./tick";

/** A single order-book level. Matches the {price, size} string shape the
 *  Polymarket CLOB + our WS layer (lib/useLiveMarket Level) both produce. */
export type PriceLevel = { price: string; size: string };

export type MarketSide = "buy" | "sell";

export type FillEstimate = {
  /** Volume-weighted avg price per share at the estimated fill. */
  avgPrice: number | null;
  /** The last and least favorable price the estimate uses. */
  worstPrice: number | null;
  /** Total shares the book can absorb up to the requested amount. */
  shares: number;
  /** pUSD paid (BUY) or received (SELL) for the shares, before the fee. */
  usdc: number;
  /** Polymarket's taker fee: added to a BUY, taken out of a SELL. */
  feeUsd: number;
  /** Distance of avgPrice from the mid, in percent (positive = unfavorable). */
  slippagePct: number | null;
  /** True iff the book has enough depth to fully absorb the request. */
  fullyFillable: boolean;
};

const EMPTY: FillEstimate = {
  avgPrice: null,
  worstPrice: null,
  shares: 0,
  usdc: 0,
  feeUsd: 0,
  slippagePct: null,
  fullyFillable: false,
};

/**
 * Walk the order book to estimate the volume-weighted fill for a market order.
 * For BUY we hit the asks (lowest price first); for SELL we hit the bids
 * (highest price first). Polymarket's book convention puts the inside-of-book
 * at `array[length - 1]` on BOTH sides, so we reverse to iterate best→worst.
 *
 * @param amount BUY: USD to spend. SELL: shares to sell.
 * @param feeRate Polymarket's taker fee rate for the market (lib/fees.ts).
 */
export function estimateMarketFill({
  side,
  amount,
  asks,
  bids,
  mid,
  feeRate = 0,
}: {
  side: MarketSide;
  amount: number;
  asks: PriceLevel[];
  bids: PriceLevel[];
  mid: number | null;
  feeRate?: number;
}): FillEstimate {
  if (!isFinite(amount) || amount <= 0) return EMPTY;
  const levels = side === "buy" ? [...asks].reverse() : [...bids].reverse();
  if (levels.length === 0) return EMPTY;

  let sharesAccum = 0;
  let usdcAccum = 0;
  let feeUsd = 0;
  let remaining = amount;
  let worstPrice: number | null = null;
  for (const lvl of levels) {
    const price = parseFloat(lvl.price);
    const sizeAvailable = parseFloat(lvl.size);
    if (!isFinite(price) || !isFinite(sizeAvailable) || sizeAvailable <= 0)
      continue;
    if (side === "buy") {
      const usdcAtLvl = Math.min(remaining, sizeAvailable * price);
      const sharesAtLvl = usdcAtLvl / price;
      sharesAccum += sharesAtLvl;
      usdcAccum += usdcAtLvl;
      feeUsd += takerFeeUsd(sharesAtLvl, price, feeRate);
      remaining -= usdcAtLvl;
    } else {
      const sharesAtLvl = Math.min(remaining, sizeAvailable);
      const usdcAtLvl = sharesAtLvl * price;
      sharesAccum += sharesAtLvl;
      usdcAccum += usdcAtLvl;
      feeUsd += takerFeeUsd(sharesAtLvl, price, feeRate);
      remaining -= sharesAtLvl;
    }
    worstPrice = price;
    if (remaining <= 1e-9) break;
  }

  const fullyFillable = remaining <= 1e-9;
  const avgPrice = sharesAccum > 0 ? usdcAccum / sharesAccum : null;
  // Signed so that positive === unfavorable on BOTH sides (see FillEstimate
  // doc). BUY is unfavorable when the fill lands ABOVE mid; SELL is unfavorable
  // when it lands BELOW mid — so the SELL numerator flips.
  const slippagePct =
    avgPrice != null && mid != null && mid > 0
      ? (side === "buy" ? (avgPrice - mid) : (mid - avgPrice)) / mid * 100
      : null;
  return {
    avgPrice,
    worstPrice,
    shares: sharesAccum,
    usdc: usdcAccum,
    feeUsd,
    slippagePct,
    fullyFillable,
  };
}

/** How far beyond its estimate a market order may trade. Prices move while the
 *  wallet waits for a signature. */
const PRICE_TOLERANCE = 0.05;

/**
 * The worst price a market order accepts: at most 5% beyond the last price in
 * its estimate. A buy still spends its whole amount when shares are cheaper than
 * this, and then gets more of them.
 */
export function marketPriceLimit(
  side: MarketSide,
  worstPrice: number,
  tick: number,
): number {
  const steps =
    side === "buy"
      ? Math.max(
          Math.floor((worstPrice * (1 + PRICE_TOLERANCE)) / tick + 1e-6),
          Math.ceil(worstPrice / tick - 1e-6),
        )
      : Math.min(
          Math.ceil((worstPrice * (1 - PRICE_TOLERANCE)) / tick - 1e-6),
          Math.floor(worstPrice / tick + 1e-6),
        );
  const price = Math.min(1 - tick, Math.max(tick, steps * tick));
  return Number(price.toFixed(decimalsForTick(tick)));
}

/** Whether a sale brings in much less than expected: more than 5% and more than
 *  a dollar. The user is then asked first. */
export function sellsFarBelow(offerUsd: number, expectedUsd: number): boolean {
  return offerUsd < expectedUsd * 0.95 && expectedUsd - offerUsd > 1;
}

/** The levels of a book reply, sorted the way the functions here expect. */
export function sortLevels(raw: unknown, side: "bids" | "asks"): PriceLevel[] {
  const levels = (Array.isArray(raw) ? (raw as PriceLevel[]) : []).filter(
    (l) => parseFloat(l?.price) > 0 && parseFloat(l?.size) > 0,
  );
  return levels.sort((a, b) =>
    side === "bids"
      ? parseFloat(a.price) - parseFloat(b.price)
      : parseFloat(b.price) - parseFloat(a.price),
  );
}

/**
 * The part of a limit order that the book can fill at once, and Polymarket's
 * fee for it. The rest waits in the book and pays no fee. A limit order asks for
 * a number of shares, so a buy costs less when some are cheaper than its price.
 */
export function limitFillNow({
  side,
  shares,
  price,
  asks,
  bids,
  feeRate = 0,
}: {
  side: MarketSide;
  shares: number;
  price: number;
  asks: PriceLevel[];
  bids: PriceLevel[];
  feeRate?: number;
}): { shares: number; feeUsd: number } {
  const levels = side === "buy" ? [...asks].reverse() : [...bids].reverse();
  let filled = 0;
  let feeUsd = 0;
  let left = shares;
  for (const lvl of levels) {
    const at = parseFloat(lvl.price);
    const size = parseFloat(lvl.size);
    if (!isFinite(at) || !isFinite(size) || size <= 0) continue;
    if (side === "buy" ? at > price + 1e-9 : at < price - 1e-9) break;
    const take = Math.min(left, size);
    if (!(take > 1e-9)) break;
    filled += take;
    left -= take;
    feeUsd += takerFeeUsd(take, at, feeRate);
  }
  return { shares: filled, feeUsd };
}
