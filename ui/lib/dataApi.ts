// Reads from Polymarket's Data API v2 and returns the row shapes the app uses.
// Version 1 of this API was switched off on 2026-11-02, and the CLOB's price
// history on 2026-12-11. v2 wraps rows in `data`, names fields in snake_case and
// pages with a cursor: https://docs.polymarket.com/migrate/data-api-v1-to-v2
//
// No React here: scripts/build-leaderboard-stats.ts uses this file too.

import type { MarketVersion } from "./marketInfo";
import type { Trade } from "./walletPnl";

const BASE = "https://data-api.polymarket.com/v2";

export type Position = {
  proxyWallet: string;
  asset: string; // token ID (uint256 as a decimal string)
  conditionId: string;
  /** Which Polymarket contracts hold these shares. */
  version: MarketVersion;
  size: number; // shares currently held
  avgPrice: number; // volume-weighted entry price
  initialValue: number; // size × avgPrice
  currentValue: number; // size × curPrice
  cashPnl: number; // unrealized P&L in USDC
  percentPnl: number; // unrealized P&L as a percentage (25 = +25%)
  realizedPnl: number; // realized P&L from earlier sells of this position
  curPrice: number; // price Polymarket marks the position at
  redeemable: boolean;
  mergeable: boolean;
  title: string;
  /** Slug of the market itself (polymarket.com/market/<slug>). */
  slug: string;
  icon?: string;
  /** Slug of the event the market belongs to (polymarket.com/event/<slug>). */
  eventSlug?: string;
  outcome: string; // "Yes" | "No" | "Up" | "Down" | …
  outcomeIndex: number; // 0 | 1
  endDate?: string;
  negativeRisk: boolean;
};

/**
 * What can still be done with a position:
 * - "open": it can be sold.
 * - "won": its market has settled and there is money to claim.
 * - "done": nothing. It settled at zero, or it is a leftover of less than 0.01
 *   shares, which is too small to sell.
 *
 * Polymarket calls every settled position "redeemable", losers included.
 */
export type PositionStage = "open" | "won" | "done";

export function stageOf(
  p: Pick<Position, "redeemable" | "currentValue" | "size">,
): PositionStage {
  if (p.redeemable) return p.currentValue >= 0.005 ? "won" : "done";
  return p.size >= 0.01 ? "open" : "done";
}

export type Holder = { proxyWallet: string; name: string; amount: number };
export type HolderGroup = { token: string; holders: Holder[] };
export type PricePoint = { t: number; p: number };

type Row = Record<string, unknown>;
type Params = Record<string, string | number | boolean | null | undefined>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const text = (v: unknown): string | undefined => str(v) || undefined;
const num = (v: unknown): number => {
  const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
/** Polymarket sends placeholders such as 999 while a trade is being indexed. */
const outcomeIndex = (v: unknown, outcome: unknown): 0 | 1 | undefined =>
  v === 0 || v === 1
    ? v
    : /^(yes|up)$/i.test(str(outcome))
      ? 0
      : /^(no|down)$/i.test(str(outcome))
        ? 1
        : undefined;

async function get(
  path: string,
  params: Params,
  init?: RequestInit,
): Promise<{ data: unknown; next: string | null }> {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v != null) query.set(k, String(v));
  }
  const r = await fetch(`${BASE}/${path}?${query}`, {
    cache: "no-store",
    ...init,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = (await r.json()) as {
    data?: unknown;
    pagination?: { next_cursor?: unknown } | null;
  } | null;
  // A reply without `data` isn't "no rows". Say so, or a changed or failing
  // endpoint would show up as an empty portfolio.
  if (!body || typeof body !== "object" || !("data" in body)) {
    throw new Error(`Unexpected reply from ${path}`);
  }
  return { data: body.data, next: text(body.pagination?.next_cursor) ?? null };
}

function rowsOf(path: string, data: unknown): Row[] {
  if (data == null) return [];
  if (!Array.isArray(data)) throw new Error(`Unexpected reply from ${path}`);
  return data.filter((r): r is Row => !!r && typeof r === "object");
}

export function toPosition(r: Row): Position {
  const size = num(r.current_size);
  const avgPrice = num(r.avg_price);
  const module = str((r.metadata as Row | null | undefined)?.module);
  return {
    proxyWallet: str(r.proxy_wallet),
    asset: str(r.token_id),
    conditionId: str(r.condition_id),
    version: module && module !== "v1_ctf" ? "v2" : "v1",
    size,
    avgPrice,
    initialValue: size * avgPrice,
    currentValue: num(r.current_value),
    cashPnl: num(r.unrealized_pnl),
    percentPnl: num(r.percent_pnl),
    realizedPnl: num(r.realized_pnl),
    curPrice: num(r.current_price),
    redeemable: r.redeemable === true,
    mergeable: r.mergeable === true,
    title: str(r.title),
    slug: str(r.slug),
    icon: text(r.icon),
    eventSlug: text(r.event_slug),
    outcome: str(r.outcome),
    outcomeIndex: outcomeIndex(r.outcome_index, r.outcome) ?? 0,
    endDate: text(r.end_date),
    negativeRisk: r.negative_risk === true,
  };
}

/** Null for rows that aren't a plain buy or sell. */
export function toTrade(r: Row): Trade | null {
  const side = r.side === "BUY" || r.side === "SELL" ? r.side : null;
  if (!side || !str(r.token_id)) return null;
  return {
    proxyWallet: str(r.proxy_wallet),
    side,
    asset: str(r.token_id),
    conditionId: str(r.condition_id),
    size: num(r.size),
    price: num(r.price),
    timestamp: num(r.timestamp),
    title: text(r.title),
    slug: text(r.slug),
    eventSlug: text(r.event_slug),
    icon: text(r.icon),
    outcome: text(r.outcome),
    outcomeIndex: outcomeIndex(r.outcome_index, r.outcome),
    transactionHash: text(r.transaction_hash),
  };
}

const POSITIONS_PAGE = 500;
const POSITIONS_MAX_PAGES = 3;
const POSITIONS_LIMIT = POSITIONS_PAGE * POSITIONS_MAX_PAGES;

/** Everything an account still holds, settled winners and losers included,
 *  largest value first. Stops at 1,500 positions. */
export async function fetchPositions(user: string): Promise<Position[]> {
  const out: Position[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < POSITIONS_MAX_PAGES; page++) {
    const { data, next } = await get("positions", {
      user,
      limit: POSITIONS_PAGE,
      filter_amount: 0, // the default leaves out holdings under one share
      cursor,
    });
    out.push(...rowsOf("positions", data).map(toPosition));
    if (!next) break;
    cursor = next;
  }
  return out;
}

/** The number of these positions that pass the test, as text. It ends in "+"
 *  when the account may have more than fetchPositions loads. */
export function countText(
  loaded: Position[],
  test: (p: Position) => boolean,
): string {
  const n = loaded.filter(test).length.toLocaleString("en-US");
  return loaded.length >= POSITIONS_LIMIT ? `${n}+` : n;
}

/** What an account's open positions are worth together, in dollars. */
export async function fetchPositionsValue(user: string): Promise<number> {
  const { data } = await get("value", { user });
  const value = (data as Row | null)?.value;
  if (typeof value !== "number") throw new Error("Unexpected reply from value");
  return value;
}

/** One page of trades, newest first, for an account or a market. An account's
 *  resting orders that got filled count too, unless `takerOnly` is set. */
export async function fetchTradesPage(
  query: {
    user?: string;
    condition?: string;
    limit: number;
    cursor?: string | null;
    takerOnly?: boolean;
  },
  init?: RequestInit,
): Promise<{ trades: Trade[]; next: string | null }> {
  const { takerOnly = false, ...rest } = query;
  const { data, next } = await get(
    "trades",
    { ...rest, taker_only: takerOnly },
    init,
  );
  return {
    trades: rowsOf("trades", data)
      .map(toTrade)
      .filter((t): t is Trade => t != null),
    next,
  };
}

/** An account's trades, newest first, up to `maxPages` pages of `limit`. */
export async function fetchUserTrades(
  user: string,
  { limit, maxPages }: { limit: number; maxPages: number },
  init?: RequestInit,
): Promise<Trade[]> {
  const out: Trade[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const { trades, next } = await fetchTradesPage(
      { user, limit, cursor },
      init,
    );
    out.push(...trades);
    if (!next) break;
    cursor = next;
  }
  return out;
}

/** Largest holders of each outcome of a market. */
export async function fetchHolders(
  condition: string,
  limit: number,
): Promise<HolderGroup[]> {
  const { data } = await get("holders", { condition, limit });
  return rowsOf("holders", data).map((group) => ({
    token: str(group.token_id),
    holders: (Array.isArray(group.holders) ? (group.holders as Row[]) : [])
      .map((h) => ({
        proxyWallet: str(h?.proxy_wallet),
        name: str(h?.pseudonym) || str(h?.name),
        amount: num(h?.amount),
      }))
      .filter((h) => /^0x[0-9a-f]{40}$/i.test(h.proxyWallet) && h.amount > 0),
  }));
}

export type HistoryInterval = "1d" | "1w" | "1m" | "max";

/** Price of a token over time, oldest first. `t` is in milliseconds. */
export async function fetchPriceHistory(
  tokenId: string,
  interval: HistoryInterval,
  bucketSeconds: number,
): Promise<PricePoint[]> {
  const { data } = await get("prices-history", {
    token_id: tokenId,
    interval,
    bucket_seconds: bucketSeconds,
  });
  // The chart draws nothing at all when two points share a time or are out of
  // order, so make sure neither can happen.
  const points = new Map<number, number>();
  for (const r of rowsOf("prices-history", data)) {
    if (num(r.timestamp) > 0 && r.price != null) {
      points.set(num(r.timestamp) * 1000, Math.max(0, Math.min(1, num(r.price))));
    }
  }
  return [...points].map(([t, p]) => ({ t, p })).sort((a, b) => a.t - b.t);
}
