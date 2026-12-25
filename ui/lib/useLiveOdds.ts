"use client";

import { useMemo } from "react";
import { CLOB_HOST } from "./marketInfo";
import type { TableRow } from "./types";
import { useLiveMidMap } from "./useLiveMarket";
import { usePolledResource } from "./usePolledResource";

/** A row with current odds. `closed`: Polymarket no longer has an order book
 *  for the market, so it can't be traded any more. */
export type LiveRow = TableRow & { closed?: boolean };

const POLL_MS = 60_000;
/** Polymarket's limit for one request. */
const MAX_TOKENS = 500;
/** This many of the busiest rows also follow the live feed, which updates them
 *  within a second. The rest are refreshed once a minute. */
const FEED_ROWS = 50;

/**
 * Current odds for many tokens in one small request. The reply leaves out
 * tokens without an order book, which means the market has closed; those come
 * back as null.
 */
export async function fetchMidpoints(
  tokens: string[],
): Promise<Map<string, number | null>> {
  const mids = new Map<string, number | null>();
  for (let i = 0; i < tokens.length; i += MAX_TOKENS) {
    const batch = tokens.slice(i, i + MAX_TOKENS);
    const r = await fetch(`${CLOB_HOST}/midpoints`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(batch.map((token_id) => ({ token_id }))),
    });
    if (!r.ok) throw new Error(`odds: HTTP ${r.status}`);
    const reply = (await r.json()) as Record<string, string>;
    // An empty reply for a long list is a fault, not 500 closed markets.
    if (batch.length > 20 && Object.keys(reply).length === 0) {
      throw new Error("odds: empty reply");
    }
    for (const token of batch) {
      const mid = Number(reply[token]);
      mids.set(token, token in reply && isFinite(mid) ? mid : null);
    }
  }
  return mids;
}

/** Rows with their current odds, straight from Polymarket. Uses the snapshot's
 *  odds until the first reply. */
export function useLiveOdds(rows: TableRow[]): LiveRow[] {
  const tokens = useMemo(
    () => rows.flatMap((r) => (r.tokenYes ? [r.tokenYes] : [])),
    [rows],
  );
  const key = useMemo(() => [...tokens].sort().join(","), [tokens]);
  const { data: polled } = usePolledResource(() => fetchMidpoints(tokens), {
    intervalMs: POLL_MS,
    enabled: tokens.length > 0,
    deps: [key],
    pauseWhenHidden: true,
  });

  const busiest = useMemo(
    () =>
      [...rows]
        .sort((a, b) => b.volume24h - a.volume24h)
        .slice(0, FEED_ROWS)
        .flatMap((r) => (r.tokenYes ? [r.tokenYes] : [])),
    [rows],
  );
  const feed = useLiveMidMap(busiest);

  return useMemo(
    () =>
      rows.map((r) => {
        if (!r.tokenYes) return r;
        const mid = polled?.get(r.tokenYes);
        if (mid === null) return { ...r, closed: true };
        const live = feed.get(r.tokenYes) ?? mid;
        return live == null ? r : { ...r, impliedYes: live };
      }),
    [rows, polled, feed],
  );
}
