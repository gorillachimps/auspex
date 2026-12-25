"use client";

import { useEffect, useState } from "react";
import { fetchTradesPage } from "./dataApi";
import { fetchBookInfo } from "./marketInfo";
import { polymarketMarketWs } from "./polymarketWs";
import type { Trade } from "./walletPnl";

export type MarketTrade = {
  id: string;
  /** Null when Polymarket didn't name the transaction. */
  txHash: string | null;
  side: "BUY" | "SELL";
  outcome: "yes" | "no";
  price: number;
  size: number;
  notionalUsd: number;
  timestampMs: number;
};

const HISTORY = 200;
const MAX_TRADES = 500;
/** Panels opened together share one history request. */
const HISTORY_TTL_MS = 15_000;
const historyCache = new Map<string, { at: number; rows: Promise<Trade[]> }>();

function history(condition: string): Promise<Trade[]> {
  const hit = historyCache.get(condition);
  if (hit && Date.now() - hit.at < HISTORY_TTL_MS) return hit.rows;
  const rows = fetchTradesPage({
    condition,
    limit: HISTORY,
    takerOnly: true, // one row per fill; otherwise every counterparty has one
  }).then((page) => page.trades);
  historyCache.set(condition, { at: Date.now(), rows });
  rows.catch(() => historyCache.delete(condition));
  return rows;
}

/** Live trades first, then the history they don't already cover. */
export function mergeTrades(
  live: MarketTrade[],
  past: MarketTrade[],
): MarketTrade[] {
  const known = new Set(live.map((t) => t.txHash).filter(Boolean));
  return [...live, ...past.filter((t) => !t.txHash || !known.has(t.txHash))]
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, MAX_TRADES);
}

/**
 * Fills of one market, newest first: the latest 200 from Polymarket's history,
 * then live ones as they happen. `loading` covers the history request.
 */
export function useMarketTrades(market: {
  conditionId: string | null;
  tokenYes: string | null;
  tokenNo: string | null;
}): { trades: MarketTrade[]; loading: boolean; error: string | null } {
  const { conditionId, tokenYes, tokenNo } = market;
  const [live, setLive] = useState<MarketTrade[]>([]);
  const [past, setPast] = useState<MarketTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPast([]);
    setError(null);
    setLoading(true);
    (async () => {
      try {
        const id =
          conditionId ??
          (tokenYes ? (await fetchBookInfo(tokenYes)).conditionId : null);
        if (!id) throw new Error("market not found");
        const rows = await history(id);
        if (cancelled) return;
        setPast(
          rows.map((t, i) => ({
            id: `${t.transactionHash ?? i}-${t.asset}-${i}`,
            txHash: t.transactionHash ?? null,
            side: t.side,
            outcome: t.asset === tokenYes ? "yes" : "no",
            price: t.price,
            size: t.size,
            notionalUsd: t.price * t.size,
            timestampMs: t.timestamp * 1000,
          })),
        );
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conditionId, tokenYes]);

  useEffect(() => {
    setLive([]);
    const ids = [tokenYes, tokenNo].filter((x): x is string => !!x);
    if (ids.length === 0) return;
    return polymarketMarketWs.subscribe(ids, {
      onLastTrade: (e) => {
        const price = parseFloat(e.price as string);
        const size = parseFloat(e.size as string);
        if (!isFinite(price) || !(size > 0)) return;
        const at = parseFloat(e.timestamp as string);
        const timestampMs = isFinite(at) ? at : Date.now();
        const txHash =
          typeof e.transaction_hash === "string" && e.transaction_hash
            ? e.transaction_hash
            : null;
        const trade: MarketTrade = {
          id: `${txHash ?? timestampMs}-${e.asset_id}-${price}-${size}-${timestampMs}`,
          txHash,
          side: e.side === "SELL" ? "SELL" : "BUY",
          outcome: e.asset_id === tokenYes ? "yes" : "no",
          price,
          size,
          notionalUsd: price * size,
          timestampMs,
        };
        setLive((prev) =>
          prev.some((t) => t.id === trade.id)
            ? prev
            : [trade, ...prev].slice(0, MAX_TRADES),
        );
      },
    });
  }, [tokenYes, tokenNo]);

  return { trades: mergeTrades(live, past), loading, error };
}
