// Live Binance spot prices with a short server-side cache, so the screener's
// "right now" price + distance-to-trigger reflect the market NOW rather than
// the last committed snapshot. GitHub throttles the data-refresh cron to hours,
// so the snapshot's prices go stale; this overlays fresh prices on top of the
// snapshot's (slow-changing) market definitions.
//
// Same source + fallback order as enrich_state.py: data-api.binance.vision is
// not geo-blocked from datacenters the way api.binance.com is.

import "server-only";
import { httpGetText } from "./httpGet";

const BINANCE_HOSTS = [
  "https://data-api.binance.vision/api/v3/ticker/price",
  "https://api.binance.com/api/v3/ticker/price",
];

// Cache TTL. The screener client polls /api/markets every 60s and the route is
// edge-cached ~60s, so a 30s origin TTL means Binance is hit at most a couple
// times a minute per warm instance.
const TTL_MS = 30_000;
const FETCH_TIMEOUT_MS = 6_000;
// Beyond this, a last-known-good price is too old to keep presenting as "live".
// Past the ceiling we return null so callers fall back to the snapshot's own
// (freshness-labeled) prices instead of pinning a green "Live" on hours-old spot.
const STALE_CEILING_MS = 10 * 60_000;

export type LivePrices = {
  prices: Record<string, number>; // "BTCUSDT" -> 62185.1
  fetchedAt: number; // epoch ms
};

let cache: LivePrices | null = null;
let inFlight: Promise<LivePrices | null> | null = null;

async function fetchAllTickers(): Promise<LivePrices | null> {
  for (const host of BINANCE_HOSTS) {
    try {
      // node:https, not fetch(). A fetch() made during a render joins that
      // route's ISR bookkeeping: `cache: "no-store"` would force the home and
      // market pages into per-request rendering, and a `next.revalidate`
      // caps their ISR window at that value (Next uses the shortest), so the
      // old 300 s here would have held the home page's 30-minute window to
      // 5 minutes. The 30 s in-process TTL above keeps these prices fresh.
      const text = await httpGetText(host, FETCH_TIMEOUT_MS);
      if (!text) continue;
      const body: unknown = JSON.parse(text);
      if (!Array.isArray(body)) continue;
      const prices: Record<string, number> = {};
      for (const row of body) {
        if (
          row &&
          typeof row === "object" &&
          typeof (row as { symbol?: unknown }).symbol === "string"
        ) {
          const sym = (row as { symbol: string }).symbol;
          const p = Number((row as { price?: unknown }).price);
          if (Number.isFinite(p) && p > 0) prices[sym] = p;
        }
      }
      if (Object.keys(prices).length > 0) {
        return { prices, fetchedAt: Date.now() };
      }
    } catch {
      // try the next host
    }
  }
  return null;
}

/**
 * Fresh-or-cached live prices. Returns the last-known-good cache if a refresh
 * fails, and null only if we have never successfully fetched — callers then
 * fall back to the snapshot's own prices (i.e. current behavior, no regression).
 */
export async function getLivePrices(): Promise<LivePrices | null> {
  if (cache && Date.now() - cache.fetchedAt < TTL_MS) return cache;
  if (inFlight) return inFlight;
  inFlight = fetchAllTickers()
    .then((fresh) => {
      if (fresh) cache = fresh;
      // Serve last-known-good on a failed refresh, but NOT past the staleness
      // ceiling — an old spot must not keep reading as "live" indefinitely.
      if (cache && Date.now() - cache.fetchedAt <= STALE_CEILING_MS) return cache;
      return null;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
