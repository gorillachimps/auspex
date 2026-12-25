"use client";

import { fetchUserTrades } from "./dataApi";
import { usePolledResource } from "./usePolledResource";
import type { Trade } from "./walletPnl";

// 5 pages of 500 is enough for the 30-day window we care about on typical
// active wallets. Heavy whales may have older trades that won't appear in the
// curve.
const MAX_PAGES = 5;
const PAGE_LIMIT = 500;
/** Trades loaded at most. An account that reaches it probably has older ones. */
export const TRADES_LIMIT = MAX_PAGES * PAGE_LIMIT;
const REFRESH_MS = 60_000;

type State = {
  trades: Trade[] | null;
  loading: boolean;
  error: string | null;
};

/**
 * The trade history of a Polymarket account, up to the page cap. Refreshes
 * every minute. `trades: null` means the first load isn't done yet, which
 * distinguishes loading from empty.
 */
export function useWalletTrades(
  proxy: `0x${string}` | null | undefined,
): State {
  const { data, loading, error } = usePolledResource<Trade[]>(
    () =>
      fetchUserTrades(proxy as string, {
        limit: PAGE_LIMIT,
        maxPages: MAX_PAGES,
      }),
    { intervalMs: REFRESH_MS, enabled: !!proxy, deps: [proxy] },
  );

  return { trades: data, loading, error };
}
