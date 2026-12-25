// FIFO realized P&L from an account's trades, plus mark-to-market unrealized
// from its positions (both read through lib/dataApi.ts). Used by the Wallets
// tracker. Pure functions, no React, no fetching — testable in isolation.
//
// FIFO is the convention Polymarket itself uses for cost basis. The math:
//   For each asset (a specific outcome of a specific market), walk trades
//   in chronological order. BUYs push onto a queue at their per-share price.
//   SELLs pop from the front of the queue (oldest buys first), realising
//   `(sell_price - buy_price) * matched_size` per match. Any remaining
//   open position is marked to market using the position's curPrice.

export type Trade = {
  proxyWallet: string;
  side: "BUY" | "SELL";
  asset: string; // tokenid (specific outcome of a market)
  conditionId: string;
  size: number;
  price: number;
  timestamp: number; // unix seconds
  title?: string;
  slug?: string;
  eventSlug?: string;
  icon?: string;
  outcome?: string;
  outcomeIndex?: number;
  transactionHash?: string;
};

// Minimal position shape we need. Compatible with useUserPositions.Position.
export type PnlPosition = {
  asset: string;
  size: number;
  avgPrice: number;
  currentValue: number;
  cashPnl: number;
};

export type PnlPoint = {
  /** Unix milliseconds — sample taken at the closing trade. */
  t: number;
  /** Cumulative realized P&L (USDC) up to and including this trade. */
  cumRealized: number;
};

export type WalletPnl = {
  /** Cumulative realized P&L across the wallet's entire history. */
  realizedTotal: number;
  /** Realized P&L within the last 30 days. */
  realized30d: number;
  /** Realized P&L within the last 7 days. */
  realized7d: number;
  /** Mark-to-market unrealized on currently open positions. */
  unrealized: number;
  /** Total (realized lifetime + unrealized). */
  total: number;
  /** Sample points for the P&L curve, in chronological order. */
  curve: PnlPoint[];
  /** Count of SELL trades — proxy for "positions closed". */
  closedCount: number;
  /** Count of SELLs where the per-trade realized P&L was positive. */
  wonCount: number;
};

const SECONDS_PER_DAY = 86_400;

/**
 * Compute realized + unrealized P&L for a wallet from its trades and
 * current open positions. Pure function — call with whatever data you've
 * fetched.
 */
export function computeWalletPnl(
  trades: Trade[],
  positions: PnlPosition[],
): WalletPnl {
  // Group trades by asset (outcome token).
  const byAsset = new Map<string, Trade[]>();
  for (const t of trades) {
    if (!t.asset) continue;
    const arr = byAsset.get(t.asset) ?? [];
    arr.push(t);
    byAsset.set(t.asset, arr);
  }

  // Walk each asset's tape, FIFO-matching. Collect closing-trade samples
  // into a single flat curve sorted at the end.
  const closingTrades: { t: number; pnl: number }[] = [];
  let closedCount = 0;
  let wonCount = 0;

  for (const [, assetTrades] of byAsset) {
    assetTrades.sort((a, b) => a.timestamp - b.timestamp);

    // FIFO queue of open BUYs: each lot tracks remaining size and entry price.
    const buyLots: { size: number; price: number }[] = [];

    for (const trade of assetTrades) {
      if (!isFinite(trade.size) || !isFinite(trade.price) || trade.size <= 0) {
        continue;
      }

      if (trade.side === "BUY") {
        buyLots.push({ size: trade.size, price: trade.price });
        continue;
      }
      // Only BUY and SELL participate in realized P&L. Anything else
      // (e.g. REDEEM or MERGE event types from adjacent endpoints, or
      // unexpected new side values) is skipped — silently treating an
      // unknown side as a SELL was the Apr 6 lesson: subscript-then-assume
      // is exactly how unvalidated API responses leak into math.
      if (trade.side !== "SELL") continue;

      // SELL — match against FIFO buy queue.
      let remaining = trade.size;
      let realizedThisTrade = 0;
      while (remaining > 0 && buyLots.length > 0) {
        const lot = buyLots[0];
        const matched = Math.min(remaining, lot.size);
        realizedThisTrade += matched * (trade.price - lot.price);
        remaining -= matched;
        lot.size -= matched;
        if (lot.size <= 1e-9) buyLots.shift();
      }
      // If `remaining > 0` here, the wallet sold more than it bought — usually
      // a short or a redemption. We don't record realized P&L on the unmatched
      // portion since we don't have its cost basis. Polymarket's own
      // realizedPnl on /positions handles this edge case; we accept some drift
      // vs their server-side number in exchange for the FIFO simplicity.

      closingTrades.push({ t: trade.timestamp * 1000, pnl: realizedThisTrade });
      closedCount += 1;
      if (realizedThisTrade > 0) wonCount += 1;
    }
  }

  // Sort closing trades chronologically and build the cumulative curve.
  // Dedup by timestamp: when multiple SELLs land in the same second
  // (common — Polymarket data-api gives unix-second precision, so anything
  // closed in the same second collides), keep only the LAST cumulative
  // value for that second. Charting libs like lightweight-charts reject
  // duplicate time keys and silently fail to draw the series otherwise.
  closingTrades.sort((a, b) => a.t - b.t);
  const curveByT = new Map<number, number>();
  let running = 0;
  for (const c of closingTrades) {
    running += c.pnl;
    curveByT.set(c.t, running);
  }
  const curve: PnlPoint[] = [...curveByT.entries()]
    .map(([t, cumRealized]) => ({ t, cumRealized }))
    .sort((a, b) => a.t - b.t);

  const realizedTotal = running;

  // Realized over windows: find the cumulative at the window's boundary and
  // subtract from final.
  const now = Date.now();
  const cutoff30 = now - 30 * SECONDS_PER_DAY * 1000;
  const cutoff7 = now - 7 * SECONDS_PER_DAY * 1000;

  function cumAt(cutoffMs: number): number {
    // Last sample BEFORE the cutoff. If no samples before, 0.
    let last = 0;
    for (const p of curve) {
      if (p.t < cutoffMs) last = p.cumRealized;
      else break;
    }
    return last;
  }

  const realized30d = realizedTotal - cumAt(cutoff30);
  const realized7d = realizedTotal - cumAt(cutoff7);

  // Unrealized = sum of per-position cashPnl (Polymarket's server-side mark).
  // Could also re-derive from (currentValue - size*avgPrice); these tend to
  // match. We trust /positions' cashPnl since it uses live order-book mid.
  const unrealized = positions.reduce(
    (s, p) => s + (isFinite(p.cashPnl) ? p.cashPnl : 0),
    0,
  );

  return {
    realizedTotal,
    realized30d,
    realized7d,
    unrealized,
    total: realizedTotal + unrealized,
    curve,
    closedCount,
    wonCount,
  };
}

export type TraderTag = {
  label: string;
  tone: "sharp" | "whale" | "good" | "active" | "caution" | "bad";
  hint: string;
};

/**
 * Heuristic "smart money" tags from the wallet's recent trade history (capped
 * at the ~2500 trades useWalletTrades pulls) + computed P&L. These are coarse
 * signals to help triage "is this worth copying", NOT guarantees — sample
 * sizes are bounded and the windows are recent-only. Caution tags (Short
 * history, Underwater) are surfaced deliberately so the read isn't one-sided.
 *
 * `complete` says whether these are all the trades the wallet ever made. A busy
 * wallet's latest 2,500 can span two days, which says nothing about its age.
 */
export function deriveTraderTags(
  pnl: WalletPnl,
  trades: Trade[],
  complete: boolean,
): TraderTag[] {
  const tags: TraderTag[] = [];
  const n = trades.length;
  let notional = 0;
  let minTs = Number.POSITIVE_INFINITY;
  let maxTs = 0;
  for (const t of trades) {
    const v = t.size * t.price;
    if (isFinite(v)) notional += Math.abs(v);
    if (isFinite(t.timestamp)) {
      if (t.timestamp < minTs) minTs = t.timestamp;
      if (t.timestamp > maxTs) maxTs = t.timestamp;
    }
  }
  const winRate = pnl.closedCount > 0 ? pnl.wonCount / pnl.closedCount : 0;
  const spanDays = maxTs > minTs ? (maxTs - minTs) / SECONDS_PER_DAY : 0;

  if (pnl.closedCount >= 20 && winRate >= 0.6 && pnl.realizedTotal > 0) {
    tags.push({
      label: "Sharp",
      tone: "sharp",
      hint: `${Math.round(winRate * 100)}% win rate over ${pnl.closedCount} closed trades`,
    });
  }
  if (notional >= 100_000) {
    const k =
      notional >= 1_000_000
        ? `$${(notional / 1_000_000).toFixed(1)}M`
        : `$${Math.round(notional / 1000)}k`;
    tags.push({ label: "Whale", tone: "whale", hint: `~${k} traded (recent history)` });
  }
  if (pnl.closedCount >= 5 && pnl.total > 0) {
    tags.push({ label: "In profit", tone: "good", hint: "net positive: realized + unrealized" });
  }
  if (n >= 500) {
    tags.push({ label: "High activity", tone: "active", hint: `${n}+ recent trades` });
  }
  if (complete && n > 0 && (n < 10 || spanDays < 14)) {
    tags.push({
      label: "Short history",
      tone: "caution",
      hint: "few trades, or all of them within two weeks",
    });
  }
  if (pnl.closedCount >= 20 && pnl.realizedTotal < 0) {
    tags.push({
      label: "Underwater",
      tone: "bad",
      hint: `realized P&L negative over ${pnl.closedCount} closed trades`,
    });
  }
  return tags;
}
