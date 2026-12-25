"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  polymarketMarketWs,
  type PriceChange,
  type WsStatus,
} from "./polymarketWs";
import {
  fetchBook,
  NoOrderBook,
  parseBookInfo,
  type BookInfo,
} from "./marketInfo";

/**
 * Public React hooks over the Polymarket market-data WS singleton.
 *
 * Pricing convention reminders (matches the HTTP /book endpoint):
 *   - bids are sorted ASCENDING by price → best bid is at array[length - 1]
 *   - asks are sorted DESCENDING by price → best ask is at array[length - 1]
 *
 * Hooks here normalise event payloads, sort levels per the above, and expose
 * stable React state. The singleton WS only dispatches events to subscribers;
 * it doesn't cache books.
 */

export type Level = { price: string; size: string };

export type LiveBook = {
  bids: Level[];
  asks: Level[];
  /** Server-supplied timestamp string, opaque format. */
  timestamp?: string;
  /** Monotonically increasing version, useful for memo deps. */
  version: number;
  /** Contract version, minimum size and tick from Polymarket's HTTP reply.
   *  Null until it arrives (the live feed doesn't carry them). */
  info: BookInfo | null;
  /** Polymarket has no book for this token: the market has closed. */
  closed?: boolean;
};

export type LiveLastTrade = {
  price: number;
  size: number;
  side: "BUY" | "SELL";
  /** Unix milliseconds. */
  timestamp: number;
};

/** Price strings are normalised so "0.640" and "0.64" are one level. */
type Levels = Map<string, string>;
const levelKey = (price: string) => String(Number(price));

function toLevels(raw: unknown): Levels {
  const levels: Levels = new Map();
  for (const l of Array.isArray(raw) ? (raw as Level[]) : []) {
    if (l?.price && parseFloat(l.size) > 0) levels.set(levelKey(l.price), l.size);
  }
  return levels;
}

function applyChanges(bids: Levels, asks: Levels, changes: PriceChange[]) {
  for (const c of changes) {
    const side = c.side === "BUY" ? bids : asks;
    if (parseFloat(c.size) > 0) side.set(levelKey(c.price), c.size);
    else side.delete(levelKey(c.price));
  }
}

/** Best level last, on both sides: bids ascending, asks descending. */
function sorted(levels: Levels, side: "bids" | "asks"): Level[] {
  const sign = side === "bids" ? 1 : -1;
  return [...levels.entries()]
    .map(([price, size]) => ({ price, size }))
    .sort((a, b) => sign * (parseFloat(a.price) - parseFloat(b.price)));
}

/** (bid + ask) / 2, or the only side there is. Polymarket writes a missing bid
 *  as 0 and a missing ask as 1; neither is a price anyone can trade at. */
export function midOf(bid: number | null, ask: number | null): number | null {
  const b = bid != null && bid > 0 && bid < 1 ? bid : null;
  const a = ask != null && ask > 0 && ask < 1 ? ask : null;
  if (b != null && a != null) return (b + a) / 2;
  return b ?? a;
}

export function topBid(book: LiveBook | null): number | null {
  if (!book || book.bids.length === 0) return null;
  const v = parseFloat(book.bids[book.bids.length - 1].price);
  return isFinite(v) ? v : null;
}

export function topAsk(book: LiveBook | null): number | null {
  if (!book || book.asks.length === 0) return null;
  const v = parseFloat(book.asks[book.asks.length - 1].price);
  return isFinite(v) ? v : null;
}

export function midFromBook(book: LiveBook | null): number | null {
  return midOf(topBid(book), topAsk(book));
}

/** Busy markets send dozens of changes a second; the book is redrawn at most
 *  this often. */
const BOOK_FLUSH_MS = 250;

/**
 * Live order book for a single token. Null while loading.
 *
 * An HTTP `/book` request gives the first snapshot whatever state the socket is
 * in, along with the market's contract version, tick and minimum size. The
 * socket then sends changes, and a full book whenever Polymarket re-sends one.
 */
export function useLiveBook(tokenId: string | null | undefined): LiveBook | null {
  const [book, setBook] = useState<LiveBook | null>(null);
  useEffect(() => {
    setBook(null);
    if (!tokenId) return;
    let cancelled = false;
    let bids: Levels = new Map();
    let asks: Levels = new Map();
    let loaded = false;
    let info: BookInfo | null = null;
    let timestamp: string | undefined;
    let version = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Changes that arrive before the first snapshot. The ones newer than the
    // snapshot are applied on top of it.
    let early: Array<{ at: number; changes: PriceChange[] }> = [];

    function publish() {
      timer = null;
      if (cancelled || !loaded) return;
      setBook({
        bids: sorted(bids, "bids"),
        asks: sorted(asks, "asks"),
        timestamp,
        version: version++,
        info,
      });
    }

    function publishNow() {
      if (timer != null) clearTimeout(timer);
      publish();
    }

    fetchBook(tokenId)
      .then((data) => {
        if (cancelled) return;
        info = parseBookInfo(data);
        // The socket may have delivered a full book already; that one is newer.
        if (!loaded) {
          bids = toLevels(data.bids);
          asks = toLevels(data.asks);
          timestamp = data.timestamp as string | undefined;
          const at = Number(timestamp) || 0;
          for (const e of early) {
            if (e.at > at) applyChanges(bids, asks, e.changes);
          }
          early = [];
          loaded = true;
        }
        publishNow();
      })
      .catch((e) => {
        if (cancelled || loaded || !(e instanceof NoOrderBook)) {
          // No reply. A book from the socket still fills in if there is one.
          return;
        }
        setBook({ bids: [], asks: [], version: version++, info, closed: true });
      });

    const unsub = polymarketMarketWs.subscribe([tokenId], {
      onBook: (e) => {
        if (cancelled) return;
        bids = toLevels(e.bids);
        asks = toLevels(e.asks);
        timestamp = e.timestamp as string | undefined;
        early = [];
        loaded = true;
        publishNow();
      },
      onPriceChange: (e) => {
        if (cancelled) return;
        const changes = e.changes as PriceChange[];
        if (!loaded) {
          early.push({ at: Number(e.timestamp) || 0, changes });
          return;
        }
        applyChanges(bids, asks, changes);
        timer ??= setTimeout(publish, BOOK_FLUSH_MS);
      },
      onTickSizeChange: (e) => {
        const tickSize = Number(e.new_tick_size);
        if (cancelled || !info || !(tickSize > 0)) return;
        info = { ...info, tickSize };
        publishNow();
      },
    });

    return () => {
      cancelled = true;
      if (timer != null) clearTimeout(timer);
      unsub();
    };
  }, [tokenId]);
  return book;
}

/** Just the live mid (bid+ask)/2 for a token. */
export function useLiveMid(tokenId: string | null | undefined): number | null {
  const book = useLiveBook(tokenId);
  // `book` is a fresh object on every update, so its identity is enough.
  return useMemo(() => midFromBook(book), [book]);
}

/** Most recent matched trade for a token. */
export function useLastTrade(
  tokenId: string | null | undefined,
): LiveLastTrade | null {
  const [lt, setLt] = useState<LiveLastTrade | null>(null);
  useEffect(() => {
    if (!tokenId) {
      setLt(null);
      return;
    }
    const unsub = polymarketMarketWs.subscribe([tokenId], {
      onLastTrade: (e) => {
        const price = parseFloat(e.price as string);
        const size = parseFloat(e.size as string);
        const tsRaw = e.timestamp as string | undefined;
        const tsNum = tsRaw ? parseFloat(tsRaw) : NaN;
        // Polymarket sends ms in some channels, seconds in others. Normalise.
        const ts = isFinite(tsNum)
          ? tsNum > 1e12
            ? tsNum
            : tsNum * 1000
          : Date.now();
        if (isFinite(price)) {
          setLt({
            price,
            size: isFinite(size) ? size : 0,
            side: (e.side as "BUY" | "SELL") ?? "BUY",
            timestamp: ts,
          });
        }
      },
    });
    return unsub;
  }, [tokenId]);
  return lt;
}

/**
 * Batch hook for the screener: subscribe to many tokens, get a Map of live
 * mids. The returned Map identity changes when ANY mid changes, so consumers
 * should `useMemo` for derived arrays of rows.
 */
export function useLiveMidMap(tokenIds: string[]): Map<string, number> {
  const depKey = useMemo(
    () => [...new Set(tokenIds)].filter((x) => !!x).sort().join(","),
    [tokenIds],
  );
  const [mids, setMids] = useState<Map<string, number>>(() => new Map());

  useEffect(() => {
    const ids = depKey ? depKey.split(",") : [];
    if (ids.length === 0) {
      setMids(new Map());
      return;
    }
    // Prune mids for tokens that rotated out of the subscribed set. Otherwise
    // the Map keeps stale, frozen mids for markets no longer on screen and
    // grows without bound as the user filters / paginates the screener.
    const idSet = new Set(ids);
    setMids((prev) => {
      let stale = false;
      for (const k of prev.keys()) {
        if (!idSet.has(k)) {
          stale = true;
          break;
        }
      }
      if (!stale) return prev;
      const next = new Map<string, number>();
      for (const [k, v] of prev) if (idSet.has(k)) next.set(k, v);
      return next;
    });
    let cancelled = false;
    // Coalesce mid updates: events fire many times a second across the
    // subscribed set. Staging changes and flushing them on a single timer
    // collapses a burst into ONE setState (one screener re-render + re-sort)
    // instead of one per message; at this cadence the live feel is unchanged.
    const FLUSH_MS = 800;
    const pending = new Map<string, number>();

    function stage(id: string, bid: number | null, ask: number | null) {
      const mid = midOf(bid, ask);
      if (mid != null) pending.set(id, mid);
    }

    function flush() {
      if (cancelled || pending.size === 0) return;
      setMids((prev) => {
        let next: Map<string, number> | null = null;
        for (const [id, mid] of pending) {
          const cur = prev.get(id);
          if (cur != null && Math.abs(cur - mid) < 1e-9) continue;
          if (!next) next = new Map(prev);
          next.set(id, mid);
        }
        return next ?? prev;
      });
      pending.clear();
    }
    const flushTimer = setInterval(flush, FLUSH_MS);

    const unsub = polymarketMarketWs.subscribe(ids, {
      onBook: (e) => {
        const prices = (levels: unknown) =>
          [...toLevels(levels).keys()].map(Number);
        const bids = prices(e.bids);
        const asks = prices(e.asks);
        stage(
          e.asset_id as string,
          bids.length > 0 ? Math.max(...bids) : null,
          asks.length > 0 ? Math.min(...asks) : null,
        );
      },
      // Each change carries the best prices after it, so this needs no local
      // copy of the book. That matters for tokens another component already
      // subscribed to: Polymarket sends their full book only once.
      onPriceChange: (e) => {
        const last = (e.changes as PriceChange[]).at(-1);
        if (last?.best_bid == null || last.best_ask == null) return;
        stage(
          e.asset_id as string,
          parseFloat(last.best_bid),
          parseFloat(last.best_ask),
        );
      },
    });
    return () => {
      cancelled = true;
      clearInterval(flushTimer);
      unsub();
    };
  }, [depKey]);

  return mids;
}

/** WS connection status. Useful for showing a "Live"/"Reconnecting" pip. */
export function useWsStatus(): WsStatus {
  const [status, setStatus] = useState<WsStatus>("idle");
  useEffect(() => polymarketMarketWs.onStatus(setStatus), []);
  return status;
}

/** Per-token metadata needed to render a trade event into a human row. */
export type TokenInfo = {
  marketTitle: string;
  marketSlug: string;
  outcome: "yes" | "no";
  /** What the outcome is called, e.g. "Yes" or "Up". */
  outcomeName: string;
};

export type WhaleTrade = {
  /** Stable key: assetId + timestamp. */
  id: string;
  assetId: string;
  marketTitle: string;
  marketSlug: string;
  outcome: "yes" | "no";
  /** What the outcome is called, e.g. "Yes" or "Up". */
  outcomeName: string;
  side: "BUY" | "SELL";
  price: number;
  size: number;
  notionalUsd: number;
  /** Unix milliseconds. */
  timestamp: number;
};

/**
 * Tap the WS `last_trade_price` channel and surface fills whose USDC notional
 * meets a threshold. Captures live activity across the supplied tokens (the
 * screener's top-N set is the natural input).
 *
 * Returns the most recent `maxItems`, sorted newest-first. Stale on page load —
 * the feed is empty until a fresh fill arrives. Seeding from data-api would
 * fix that but isn't free; we lean on the screener already being open during
 * an active session.
 */
export function useWhaleFeed(
  tokenInfo: Map<string, TokenInfo>,
  thresholdUsd = 100,
  maxItems = 20,
): WhaleTrade[] {
  const [feed, setFeed] = useState<WhaleTrade[]>([]);
  const depKey = useMemo(
    () => [...tokenInfo.keys()].sort().join(","),
    [tokenInfo],
  );
  // Read the latest tokenInfo via a ref so the subscribe effect does NOT
  // re-run on every parent re-render that rebuilds the Map identity (which
  // happens on each screener data refresh). The handler reads current
  // metadata at event time; only the token SET (depKey) should re-subscribe.
  const tokenInfoRef = useRef(tokenInfo);
  useEffect(() => {
    tokenInfoRef.current = tokenInfo;
  }, [tokenInfo]);

  useEffect(() => {
    const ids = depKey ? depKey.split(",") : [];
    if (ids.length === 0) {
      setFeed([]);
      return;
    }
    let cancelled = false;
    const unsub = polymarketMarketWs.subscribe(ids, {
      onLastTrade: (e) => {
        if (cancelled) return;
        const assetId = e.asset_id as string;
        const info = tokenInfoRef.current.get(assetId);
        if (!info) return;
        const price = parseFloat(e.price as string);
        const size = parseFloat(e.size as string);
        const notional = price * size;
        if (!isFinite(notional) || notional < thresholdUsd) return;
        const tsRaw = e.timestamp as string | undefined;
        const tsNum = tsRaw ? parseFloat(tsRaw) : NaN;
        const ts = isFinite(tsNum)
          ? tsNum > 1e12
            ? tsNum
            : tsNum * 1000
          : Date.now();
        const trade: WhaleTrade = {
          id: `${assetId}-${ts}`,
          assetId,
          marketTitle: info.marketTitle,
          marketSlug: info.marketSlug,
          outcome: info.outcome,
          outcomeName: info.outcomeName,
          side: (e.side as "BUY" | "SELL") ?? "BUY",
          price,
          size,
          notionalUsd: notional,
          timestamp: ts,
        };
        setFeed((prev) => {
          // De-dup: if the same id arrives twice (e.g. a server re-broadcast),
          // skip the second occurrence rather than rendering two identical rows.
          if (prev.length > 0 && prev[0].id === trade.id) return prev;
          return [trade, ...prev].slice(0, maxItems);
        });
      },
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [depKey, thresholdUsd, maxItems]);

  return feed;
}

/** Rolling buy/sell flow stats for a token, derived from WS last_trade_price
 *  events over a configurable window. Useful for an "order-flow pressure" bar
 *  on the market detail page. */
export type TradePressure = {
  /** Total BUY notional in the window. */
  buyVolume: number;
  /** Total SELL notional in the window. */
  sellVolume: number;
  /** Trade count in the window. */
  count: number;
  /** Window length in ms. */
  windowMs: number;
};

export function useTradePressure(
  tokenId: string | null | undefined,
  windowMs = 5 * 60 * 1000,
): TradePressure {
  const [trades, setTrades] = useState<
    Array<{ ts: number; side: "BUY" | "SELL"; notional: number }>
  >([]);
  useEffect(() => {
    if (!tokenId) {
      setTrades([]);
      return;
    }
    setTrades([]);
    let cancelled = false;
    const unsub = polymarketMarketWs.subscribe([tokenId], {
      onLastTrade: (e) => {
        if (cancelled) return;
        const price = parseFloat(e.price as string);
        const size = parseFloat(e.size as string);
        const notional = price * size;
        if (!isFinite(notional) || notional <= 0) return;
        const tsRaw = e.timestamp as string | undefined;
        const tsNum = tsRaw ? parseFloat(tsRaw) : NaN;
        const ts = isFinite(tsNum)
          ? tsNum > 1e12
            ? tsNum
            : tsNum * 1000
          : Date.now();
        setTrades((prev) => {
          const cutoff = Date.now() - windowMs;
          const next = [
            ...prev.filter((t) => t.ts >= cutoff),
            { ts, side: (e.side as "BUY" | "SELL") ?? "BUY", notional },
          ];
          return next;
        });
      },
    });
    // Prune aged-out trades on a slow tick so a quiet market's bar doesn't
    // keep showing volume that has actually left the window. Only changes
    // state (→ re-render) when something genuinely expired.
    const prune = setInterval(() => {
      if (cancelled) return;
      setTrades((prev) => {
        const cutoff = Date.now() - windowMs;
        const next = prev.filter((t) => t.ts >= cutoff);
        return next.length === prev.length ? prev : next;
      });
    }, 5_000);
    return () => {
      cancelled = true;
      clearInterval(prune);
      unsub();
    };
  }, [tokenId, windowMs]);

  // Trim on render so the window stays current even between events.
  return useMemo(() => {
    const cutoff = Date.now() - windowMs;
    let buy = 0;
    let sell = 0;
    let count = 0;
    for (const t of trades) {
      if (t.ts < cutoff) continue;
      count++;
      if (t.side === "BUY") buy += t.notional;
      else sell += t.notional;
    }
    return { buyVolume: buy, sellVolume: sell, count, windowMs };
  }, [trades, windowMs]);
}
